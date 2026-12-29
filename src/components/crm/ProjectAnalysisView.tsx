import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Info,
  Paperclip,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { useOAStore } from '@/store/OAStoreContext';
import {
  classifyProjectRisk,
  computeAnalysisWinScore,
  formatStageLabel,
  type CustomAnalysisItem,
} from '@/config/salesMethodology';
import {
  buildAnalysisAssistantSummary,
  saveProjectAnalysis,
  syncNextPlanToDailyReport,
  uploadProjectAttachment,
} from '@/services/api/methodology.api';
import type { ProjectRecord } from '@/types/oa';

interface ProjectAnalysisViewProps {
  project: ProjectRecord;
  isClosed: boolean;
  onOpenCustomize: (section?: 'elements' | 'winForce' | 'strategy') => void;
}

interface RingSegment {
  id: string;
  label: string;
  achieved: boolean;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcSlice(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
) {
  const outerStart = polarToCartesian(cx, cy, outerR, startDeg);
  const outerEnd = polarToCartesian(cx, cy, outerR, endDeg);
  const innerEnd = polarToCartesian(cx, cy, innerR, endDeg);
  const innerStart = polarToCartesian(cx, cy, innerR, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

function splitRingLabel(label: string, segCount: number): string[] {
  const clean = label.trim();
  if (clean.length <= 3) return [clean];
  if (clean.length === 4 && segCount >= 4) {
    return [clean.slice(0, 2), clean.slice(2, 4)];
  }
  if (clean.length >= 5) {
    return [clean.slice(0, 3), clean.slice(3, 6)];
  }
  return [clean];
}

const SegmentedRingDiagram: React.FC<{
  title: string;
  doneCount: number;
  totalCount: number;
  centerCode: string;
  centerLabel: string;
  centerAchieved: boolean;
  centerId?: string;
  segments: RingSegment[];
  activeColor: string;
  focusedId: string | null;
  onSelectId: (id: string) => void;
}> = ({
  title,
  doneCount,
  totalCount,
  centerCode,
  centerLabel,
  centerAchieved,
  centerId,
  segments,
  activeColor,
  focusedId,
  onSelectId,
}) => {
  const size = 216;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = 45;
  const outerR = 96;
  const labelR = 71;
  const gapDeg = segments.length > 1 ? 3.2 : 0;
  const sliceSpan = segments.length > 0 ? 360 / segments.length : 360;
  const startOffset = segments.length >= 6 ? -30 : 0;
  const centerFocused = Boolean(centerId && focusedId === centerId);

  return (
    <div className="flex w-full max-w-[232px] flex-col items-center gap-2 lg:w-auto lg:max-w-none lg:gap-1.5">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="aspect-square w-full max-w-[176px] shrink-0 select-none sm:max-w-[184px] lg:h-[192px] lg:w-[192px] lg:max-w-none"
      >
        {segments.map((seg, idx) => {
          const start = startOffset + idx * sliceSpan + gapDeg / 2;
          const end = startOffset + (idx + 1) * sliceSpan - gapDeg / 2;
          const mid = (start + end) / 2;
          const pos = polarToCartesian(cx, cy, labelR, mid);
          const path = describeArcSlice(cx, cy, innerR, outerR, start, end);
          const lines = splitRingLabel(seg.label, segments.length);
          const isFocused = focusedId === seg.id;
          return (
            <g
              key={seg.id}
              role="button" tabIndex={0} aria-pressed={isFocused}
              aria-label={seg.label}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onSelectId(seg.id);
              }}
              onClick={() => onSelectId(seg.id)}
              className="group cursor-pointer transition-opacity hover:opacity-90"
            >
              <title>{`${seg.label}（${seg.achieved ? '已达成' : '未达成'}）`}</title>
              <path
                d={path}
                fill={seg.achieved ? activeColor : '#E8EEF5'}
                stroke={isFocused ? '#0F172A' : '#FFFFFF'}
                strokeWidth={isFocused ? 2.4 : 1.6}
                className="transition-colors duration-200"
              />
              <text
                x={pos.x}
                y={pos.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={segments.length >= 6 ? 10.5 : 11.5}
                fontWeight={600}
                fill={seg.achieved ? '#FFFFFF' : '#475569'}
              >
                {lines.length === 1 ? (
                  lines[0]
                ) : (
                  <>
                    <tspan x={pos.x} dy="-0.55em">
                      {lines[0]}
                    </tspan>
                    <tspan x={pos.x} dy="1.15em">
                      {lines[1]}
                    </tspan>
                  </>
                )}
              </text>
            </g>
          );
        })}

        <g
          role={centerId ? 'button' : undefined} tabIndex={centerId ? 0 : undefined}
            aria-label={centerLabel}
            onKeyDown={(e) => {
              if (!centerId || (e.key !== 'Enter' && e.key !== ' ')) return;
              e.preventDefault();
              onSelectId(centerId);
            }}
          onClick={() => centerId && onSelectId(centerId)}
          className={centerId ? 'cursor-pointer' : ''}
        >
          <circle
            cx={cx}
            cy={cy}
            r={38}
            fill={centerAchieved ? activeColor : '#F1F5F9'}
            stroke={centerFocused ? '#0F172A' : '#FFFFFF'}
            strokeWidth={centerFocused ? 2.6 : 2.8}
            className="transition-colors duration-200"
          />
          <text
            x={cx}
            y={cy - 7}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={centerCode.length > 2 ? 12 : 14}
            fontWeight={700}
            fill={centerAchieved ? '#FFFFFF' : '#334155'}
          >
            {centerCode}
          </text>
          <text
            x={cx}
            y={cy + 11}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={10.5}
            fontWeight={500}
            fill={centerAchieved ? 'rgba(255,255,255,0.92)' : '#64748B'}
          >
            {centerLabel}
          </text>
        </g>
      </svg>
      <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
        <span className="max-w-[156px] truncate font-medium">{title}</span>
        <span className="font-mono font-semibold tabular-nums text-slate-800">
          {doneCount}/{totalCount}
        </span>
      </div>
    </div>
  );
};

export const ProjectAnalysisView: React.FC<ProjectAnalysisViewProps> = ({
  project,
  isClosed,
  onOpenCustomize,
}) => {
  const {
    methodologyConfig,
    isFeatureEnabled,
    updateProject,
    updateProjectAnalysisEntry,
    syncProjectNextPlanToDailyReport,
    addProjectFollowLog,
    pushToast,
    user,
  } = useOAStore();

  const [assistantOpen, setAssistantOpen] = useState(false);
  const [scoreTipOpen, setScoreTipOpen] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [planSyncedFlash, setPlanSyncedFlash] = useState(false);
  const [mobileOpenIds, setMobileOpenIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    const firstBySection = new Set<string>();
    methodologyConfig.analysisItems.forEach((it) => {
      if (it.enabled && !firstBySection.has(it.section)) {
        firstBySection.add(it.section);
        init[it.id] = true;
      }
    });
    return init;
  });

  const enabledItems = useMemo(
    () => methodologyConfig.analysisItems.filter((it) => it.enabled),
    [methodologyConfig.analysisItems]
  );

  const elementsItems = useMemo(
    () => enabledItems.filter((it) => it.section === 'elements'),
    [enabledItems]
  );
  const winForceItems = useMemo(
    () => enabledItems.filter((it) => it.section === 'winForce'),
    [enabledItems]
  );
  const strategyItems = useMemo(
    () => enabledItems.filter((it) => it.section === 'strategy'),
    [enabledItems]
  );

  const entries = project.analysisEntries || {};
  const isAchieved = (id: string) => Boolean(entries[id]?.achieved);

  // 动态计算 xWyF 量化得分、赢率等级与风险归类（资金/流程/技术=高风险，时间/竞争=冲刺）
  const scoreStats = useMemo(() => {
    const score = computeAnalysisWinScore(methodologyConfig, entries);
    const riskClass = classifyProjectRisk(project.riskType, project.projectStatus, {
      winStatus: project.winStatus,
      wScore: score.wScore,
      fScore: score.fScore,
    });
    return { ...score, riskClass };
  }, [methodologyConfig, entries, project.riskType, project.projectStatus, project.winStatus]);

  const leftCore = elementsItems.find((it) => it.isCenterCore);
  const leftOuter = useMemo(() => {
    const raw = elementsItems.filter((it) => !it.isCenterCore);
    const order = ['an-partner', 'an-process', 'an-need', 'an-decision', 'an-tech', 'an-competitor'];
    return [...raw].sort((a, b) => {
      const ia = order.indexOf(a.id);
      const ib = order.indexOf(b.id);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [elementsItems]);
  const midCore = winForceItems.find((it) => it.isCenterCore);
  const midOuter = useMemo(() => {
    const raw = winForceItems.filter((it) => !it.isCenterCore);
    const order = ['an-f-tech', 'an-f-business', 'an-f-relation'];
    return [...raw].sort((a, b) => {
      const ia = order.indexOf(a.id);
      const ib = order.indexOf(b.id);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [winForceItems]);
  const rightAllDone = strategyItems.length > 0 && strategyItems.every((it) => isAchieved(it.id));

  const stageDisplayLabel = formatStageLabel(methodologyConfig, project.stage);
  const productBadges = useMemo(() => {
    const names = (project.productLines || []).map((l) => l.productLine).filter(Boolean);
    if (names.length > 0) return names;
    return [project.brand];
  }, [project.productLines, project.brand]);

  const scrollToFactor = (id: string) => {
    setHighlightId(id);
    setMobileOpenIds((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      const mobileEl = document.getElementById(`analysis-card-${project.id}-${id}`);
      const desktopEl = document.getElementById(`analysis-row-${project.id}-${id}`);
      const targetEl =
        mobileEl && mobileEl.offsetParent !== null ? mobileEl : desktopEl;
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 2000);
  };

  const assistantSummary = useMemo(
    () => buildAnalysisAssistantSummary(project, methodologyConfig),
    [project, methodologyConfig]
  );

  const persistAnalysis = (nextEntries: typeof entries) => {
    void saveProjectAnalysis(project.id, {
      entries: nextEntries,
      methodologyConfig,
      riskType: project.riskType,
      projectStatus: project.projectStatus,
    });
  };

  const applyAssistantSuggestion = () => {
    const riskItem = strategyItems.find((i) => i.id === 'an-s-risk') || strategyItems[0];
    const stratItem = strategyItems.find((i) => i.id === 'an-s-strategy') || strategyItems[1];
    const planItem = strategyItems.find((i) => i.id === 'an-s-plan') || strategyItems[2];
    const nextEntries = { ...entries };
    if (riskItem) {
      updateProjectAnalysisEntry(project.id, riskItem.id, { content: assistantSummary.suggestedRisk });
      nextEntries[riskItem.id] = { ...(nextEntries[riskItem.id] || { achieved: false }), content: assistantSummary.suggestedRisk };
    }
    if (stratItem) {
      updateProjectAnalysisEntry(project.id, stratItem.id, { content: assistantSummary.suggestedStrategy });
      nextEntries[stratItem.id] = { ...(nextEntries[stratItem.id] || { achieved: false }), content: assistantSummary.suggestedStrategy };
    }
    if (planItem) {
      updateProjectAnalysisEntry(project.id, planItem.id, { content: assistantSummary.suggestedPlan });
      nextEntries[planItem.id] = { ...(nextEntries[planItem.id] || { achieved: false }), content: assistantSummary.suggestedPlan };
    }
    updateProject(project.id, {
      riskDetail: assistantSummary.suggestedRisk,
      strategyPlan: assistantSummary.suggestedStrategy,
      nextPlan: assistantSummary.suggestedPlan,
    });
    persistAnalysis(nextEntries);
    pushToast('已填入风险、赢单策略与下一步计划', 'success');
    setAssistantOpen(false);
  };

  const handleSyncNextPlan = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) {
      pushToast('请先填写下一步计划', 'warning');
      return;
    }
    const result = await syncNextPlanToDailyReport(project.id, {
      planText: trimmed,
      projectName: project.name,
      customerShort: project.customerShortName || project.customerName.slice(0, 6),
      stage: project.stage,
      owner: user?.name,
      dept: user?.department,
    });
    if (result.source === 'fallback') {
      pushToast('日报未同步，请重试', 'warning');
      return;
    }
    if (result.source === 'mock') syncProjectNextPlanToDailyReport(project.id, trimmed);
    setPlanSyncedFlash(true);
    window.setTimeout(() => setPlanSyncedFlash(false), 1800);
  };

  const handleUploadAttachment = async (file: File) => {
    setUploadingFile(true);
    try {
      const res = await uploadProjectAttachment(project.id, file, user?.name || '向望俊');
      if (res.source === 'fallback') {
        pushToast('附件未上传，请检查文件或存储设置', 'warning');
        return;
      }
      updateProject(project.id, {
        analysisAttachments: [res.data, ...(project.analysisAttachments || [])],
      });
      pushToast(`已上传：${res.data.name}`, 'success');
    } finally {
      setUploadingFile(false);
    }
  };

  const renderSectionTable = (
    title: string,
    sectionKey: 'elements' | 'winForce' | 'strategy',
    items: CustomAnalysisItem[],
    tone: 'blue' | 'amber' | 'emerald'
  ) => {
    const toneStyle =
      tone === 'blue'
        ? { headerBg: 'bg-[#EEF3FF]/80', bar: 'bg-[#2356D8]', titleCls: 'text-[#1D46B8]' }
        : tone === 'amber'
        ? { headerBg: 'bg-amber-50/90', bar: 'bg-[#D97706]', titleCls: 'text-[#92400E]' }
        : { headerBg: 'bg-emerald-50/85', bar: 'bg-[#0F8A5F]', titleCls: 'text-[#0F8A5F]' };

    // 按维度分组以实现合并视觉效果
    const groups: { key: string; code: string; label: string; rows: CustomAnalysisItem[] }[] = [];
    items.forEach((it) => {
      const gk = `${it.dimensionCode}__${it.dimensionLabel}`;
      const existing = groups.find((g) => g.key === gk);
      if (existing) {
        existing.rows.push(it);
      } else {
        groups.push({ key: gk, code: it.dimensionCode, label: it.dimensionLabel, rows: [it] });
      }
    });

    return (
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className={`flex items-center justify-between gap-2 px-4 py-2.5 ${toneStyle.headerBg}`}>
          <div className="flex items-center gap-2">
            <span className={`h-3.5 w-1 rounded-full ${toneStyle.bar}`} />
            <span className={`text-[13px] font-bold ${toneStyle.titleCls}`}>{title}</span>
          </div>
          <button
            type="button"
            onClick={() => onOpenCustomize(sectionKey)}
            className="inline-flex items-center gap-1 rounded-md bg-white/85 px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-[#DCE3EE] transition hover:border-[#2356D8] hover:text-[#1D46B8]"
          >
            <Settings2 className="h-3 w-3" />
            编辑话术
          </button>
        </div>

        {/* 手机端折叠问答编辑卡（单层白卡 + 细线分隔，零套盒零压扁） */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {items.map((item) => {
            const rec = entries[item.id] || { content: '', achieved: false };
            const isHighlighted = highlightId === item.id;
            const isOpen = Boolean(mobileOpenIds[item.id]);
            const isNextPlanRow = item.id === 'an-s-plan' || item.factorName.includes('计划');

            return (
              <div
                key={item.id}
                id={`analysis-card-${project.id}-${item.id}`}
                className={`transition-colors ${isHighlighted ? 'bg-[#EEF3FF]/60' : 'bg-white'}`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() =>
                    setMobileOpenIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                  }
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setMobileOpenIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                    }
                  }}
                  className="flex min-h-[52px] cursor-pointer items-center justify-between gap-2.5 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-[#1D46B8]">
                        {item.dimensionCode}
                      </span>
                      <span className="truncate text-[13px] font-bold text-slate-900">
                        {item.factorName}
                      </span>
                    </div>
                    {!isOpen && (
                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                        {rec.content?.trim() || item.guideQuestions[0] || item.placeholder || '点击展开录入'}
                      </div>
                    )}
                  </div>

                  <div
                    className="flex shrink-0 items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={isClosed}
                      aria-label={`${item.factorName}目标是否达成`}
                      onClick={() => {
                        const nextAchieved = !rec.achieved;
                        updateProjectAnalysisEntry(project.id, item.id, {
                          achieved: nextAchieved,
                        });
                        persistAnalysis({
                          ...entries,
                          [item.id]: { ...rec, achieved: nextAchieved },
                        });
                      }}
                      className={`inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition disabled:opacity-40 ${
                        rec.achieved
                          ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {rec.achieved && <Check className="h-3 w-3" />}
                      {rec.achieved ? '已达成' : '未达成'}
                    </button>
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#2356D8]' : ''
                      }`}
                    />
                  </div>
                </div>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="space-y-2.5 border-t border-[#F1F5F9] bg-[#FAFBFD]/65 px-3.5 py-3">
                        {item.guideQuestions.filter(Boolean).length > 0 && (
                          <div className="space-y-1 text-[11px] leading-relaxed text-slate-500">
                            {item.guideQuestions.filter(Boolean).map((q, qIdx) => (
                              <div key={qIdx}>{q}</div>
                            ))}
                          </div>
                        )}
                        {isNextPlanRow && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isClosed}
                              onClick={() => {
                                const text = rec.content || project.nextPlan || '';
                                if (!text.trim()) {
                                  pushToast('请先填写下一步计划', 'warning');
                                  return;
                                }
                                addProjectFollowLog(project.id, text, false, {
                                  strategy: project.strategyPlan || '',
                                  plan: text,
                                });
                              }}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-[#DCE3EE] transition hover:text-[#1D46B8] disabled:opacity-40"
                            >
                              <RefreshCw className="h-3 w-3" />
                              同步至跟踪记录
                            </button>
                            {isFeatureEnabled('synergy.dailyReport') && (
                              <button
                                type="button"
                                disabled={isClosed}
                                onClick={() => void handleSyncNextPlan(rec.content || project.nextPlan || '')}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white disabled:opacity-40"
                              >
                                {planSyncedFlash ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <CalendarCheck2 className="h-3 w-3" />
                                )}
                                {planSyncedFlash ? '已同步日报' : '同步至日报'}
                              </button>
                            )}
                          </div>
                        )}
                        <textarea
                          rows={3}
                          disabled={isClosed}
                          value={rec.content}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateProjectAnalysisEntry(project.id, item.id, { content: val });
                            if (item.id === 'an-s-strategy') {
                              updateProject(project.id, { strategyPlan: val });
                            } else if (item.id === 'an-s-plan') {
                              updateProject(project.id, { nextPlan: val });
                            } else if (item.id === 'an-s-risk') {
                              updateProject(project.id, { riskDetail: val });
                            }
                          }}
                          onBlur={() => persistAnalysis(entries)}
                          aria-label={`${item.factorName}分析依据`}
                          placeholder={item.placeholder || '请录入'}
                          className="oa-input min-h-[78px] resize-y bg-white py-2 text-xs leading-relaxed"
                        />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[650px] border-collapse text-xs lg:min-w-[780px]">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFBFD] text-left text-[11px] font-semibold text-slate-500">
                <th className="w-[78px] border-r border-[#EDF2F7] px-2.5 py-2 text-center lg:w-[104px] lg:px-3">分析维度</th>
                <th className="w-[34%] border-r border-[#EDF2F7] px-3 py-2 lg:w-[42%] lg:px-3.5">分析要素</th>
                <th className="border-r border-[#EDF2F7] px-3 py-2 lg:px-3.5">信息录入</th>
                <th className="w-[78px] px-2 py-2 text-center lg:w-[104px] lg:px-3">达成状态</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {groups.map((grp) =>
                grp.rows.map((item, rowIdx) => {
                  const rec = entries[item.id] || { content: '', achieved: false };
                  const isHighlighted = highlightId === item.id;
                  const isNextPlanRow = item.id === 'an-s-plan' || item.factorName.includes('计划');

                  return (
                    <tr
                      key={item.id}
                      id={`analysis-row-${project.id}-${item.id}`}
                      className={`align-top transition-colors ${
                        isHighlighted ? 'bg-[#EEF3FF]/70' : 'bg-white hover:bg-[#FAFBFD]'
                      }`}
                    >
                      {rowIdx === 0 && (
                        <td
                          rowSpan={grp.rows.length}
                          className="border-r border-[#EDF2F7] bg-[#FAFBFD]/60 px-2.5 py-4 text-center align-middle"
                        >
                          <div className="text-sm font-bold text-[#2356D8]">{grp.code}</div>
                          <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                            {grp.label}
                          </div>
                        </td>
                      )}

                      <td className="border-r border-[#EDF2F7] px-3.5 py-3">
                        <div className="font-bold text-slate-900">{item.factorName}</div>
                        <div className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-slate-500">
                          {item.guideQuestions.filter(Boolean).map((q, qIdx) => (
                            <div key={qIdx}>{q}</div>
                          ))}
                        </div>
                      </td>

                      <td className="border-r border-[#EDF2F7] px-3 py-3">
                        {isNextPlanRow && (
                          <div className="mb-1.5 flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isClosed}
                              onClick={() => {
                                const text = rec.content || project.nextPlan || '';
                                if (!text.trim()) {
                                  pushToast('请先填写下一步计划', 'warning');
                                  return;
                                }
                                addProjectFollowLog(project.id, text, false, {
                                  strategy: project.strategyPlan || '',
                                  plan: text,
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-[#DCE3EE] transition hover:border-[#2356D8] hover:text-[#1D46B8] disabled:opacity-40"
                            >
                              <RefreshCw className="h-3 w-3" />
                              同步至跟踪记录
                            </button>
                            {isFeatureEnabled('synergy.dailyReport') && <button
                              type="button"
                              disabled={isClosed}
                              onClick={() => void handleSyncNextPlan(rec.content || project.nextPlan || '')}
                              className="inline-flex items-center gap-1 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white disabled:opacity-40"
                            >
                              {planSyncedFlash ? (
                                <Check className="h-3 w-3" />
                              ) : (
                                <CalendarCheck2 className="h-3 w-3" />
                              )}
                              {planSyncedFlash ? '已同步日报' : '同步至日报'}
                            </button>}
                          </div>
                        )}
                        <textarea
                          rows={4}
                          disabled={isClosed}
                          value={rec.content}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateProjectAnalysisEntry(project.id, item.id, { content: val });
                            if (item.id === 'an-s-strategy') {
                              updateProject(project.id, { strategyPlan: val });
                            } else if (item.id === 'an-s-plan') {
                              updateProject(project.id, { nextPlan: val });
                            } else if (item.id === 'an-s-risk') {
                              updateProject(project.id, { riskDetail: val });
                            }
                          }}
                          onBlur={() => persistAnalysis(entries)}
                          aria-label={`${item.factorName}分析依据`}
                          placeholder={item.placeholder || '请录入'}
                          className="oa-input min-h-[88px] resize-y bg-[#FAFBFD] py-2 text-xs leading-relaxed focus:bg-white"
                        />
                      </td>

                      <td className="px-3 py-3 text-center align-middle">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isClosed}
                            onClick={() => {
                              const nextAchieved = !rec.achieved;
                              updateProjectAnalysisEntry(project.id, item.id, {
                                achieved: nextAchieved,
                              });
                              persistAnalysis({
                                ...entries,
                                [item.id]: { ...rec, achieved: nextAchieved },
                              });
                            }}
                            aria-label={`${item.factorName}目标是否达成`}
                            className={`relative h-5 w-9 rounded-full transition-colors duration-200 disabled:opacity-40 ${
                              rec.achieved ? 'bg-[#2356D8]' : 'bg-slate-300'
                            }`}
                          >
                            <span
                              className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 ${
                                rec.achieved ? 'left-[18px]' : 'left-0.5'
                              }`}
                            />
                          </button>
                        </div>
                        <div
                          className={`mt-1 text-[10.5px] font-semibold ${
                            rec.achieved ? 'text-[#0F8A5F]' : 'text-slate-400'
                          }`}
                        >
                          {rec.achieved ? '已达成' : '未达成'}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 text-xs">
      {/* 顶部三环总览可视化卡片（严格对齐图 7） */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-4">
        <div className="flex flex-col gap-2.5 border-b border-[#EDF2F7] pb-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
          <div className="relative flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="h-4 w-1 rounded-full bg-[#2356D8]" />
            <span className="text-sm font-bold text-slate-900">
              {methodologyConfig.methodologyName}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${scoreStats.winLevel.cls}`}
            >
              {scoreStats.winLevel.label}
            </span>
            <button
              type="button"
              aria-expanded={scoreTipOpen}
              onBlur={() => setScoreTipOpen(false)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && scoreTipOpen) {
                  event.stopPropagation();
                  setScoreTipOpen(false);
                }
              }}
              onClick={() => setScoreTipOpen((v) => !v)}
              className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums text-slate-700 hover:text-[#2356D8]"
              title="点击查看得分计算说明"
            >
              <span>得分 {scoreStats.wScore}W{scoreStats.fScore}F</span>
              <Info className="h-3.5 w-3.5 text-slate-400" />
            </button>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-600">
              已达成 {scoreStats.totalDone}/{scoreStats.totalCount}
            </span>
            {scoreTipOpen && (
              <div className="z-20 mt-2 w-full basis-full sm:absolute sm:left-0 sm:top-full sm:w-80 rounded-xl border border-[#DCE3EE] bg-white p-3 text-[11px] leading-relaxed text-slate-600 shadow-lg">
                <div className="font-semibold text-slate-900">赢率得分与风险规则</div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  <li>
                    <strong>W</strong> = 决定力达成数；<strong>F</strong> = 趋赢力达成数
                  </li>
                  <li>高赢率：≥1W2F；中赢率：≥1W 或 ≥2F；其余低赢率</li>
                  <li>资金 / 流程 / 技术 = 高风险；时间 / 竞争 = 冲刺</li>
                </ul>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              onClick={() => onOpenCustomize('elements')}
              className="oa-btn-ghost h-9 justify-center px-2.5 text-xs sm:h-8"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
              自定义方法论
            </button>
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#2356D8] to-[#4338CA] px-3.5 text-xs font-semibold text-white shadow-[0_2px_8px_rgba(35,86,216,0.28)] transition hover:opacity-95 sm:h-8"
            >
              <Bot className="h-3.5 w-3.5" />
              <span>项目分析秘书</span>
            </button>
          </div>
        </div>

        {/* 三组串联环形图（C+6要素 → 最高决策人+3F → S策略） */}
        <div className="grid grid-cols-1 place-items-center gap-4 py-4 sm:grid-cols-3 lg:flex lg:flex-row lg:items-center lg:justify-around lg:gap-3">
          <SegmentedRingDiagram
            title={methodologyConfig.elementsSectionTitle}
            doneCount={scoreStats.sectionProgress.elements.done}
            totalCount={scoreStats.sectionProgress.elements.total}
            centerCode={methodologyConfig.leftRingCenter.code}
            centerLabel={methodologyConfig.leftRingCenter.label}
            centerAchieved={leftCore ? isAchieved(leftCore.id) : false}
            centerId={leftCore?.id}
            segments={leftOuter.map((it) => ({
              id: it.id,
              label: it.ringLabel,
              achieved: isAchieved(it.id),
            }))}
            activeColor="#2356D8"
            focusedId={highlightId}
            onSelectId={scrollToFactor}
          />

          <ArrowRight className="hidden h-6 w-6 shrink-0 text-[#93B4FD] lg:block" />

          <SegmentedRingDiagram
            title={methodologyConfig.winForceSectionTitle}
            doneCount={scoreStats.sectionProgress.winForce.done}
            totalCount={scoreStats.sectionProgress.winForce.total}
            centerCode={methodologyConfig.midRingCenter.code}
            centerLabel={methodologyConfig.midRingCenter.label}
            centerAchieved={midCore ? isAchieved(midCore.id) : false}
            centerId={midCore?.id}
            segments={midOuter.map((it) => ({
              id: it.id,
              label: it.ringLabel,
              achieved: isAchieved(it.id),
            }))}
            activeColor="#D97706"
            focusedId={highlightId}
            onSelectId={scrollToFactor}
          />

          <ArrowRight className="hidden h-6 w-6 shrink-0 text-[#93B4FD] lg:block" />

          <SegmentedRingDiagram
            title={methodologyConfig.strategySectionTitle}
            doneCount={scoreStats.sectionProgress.strategy.done}
            totalCount={scoreStats.sectionProgress.strategy.total}
            centerCode={methodologyConfig.rightRingCenter.code}
            centerLabel={methodologyConfig.rightRingCenter.label}
            centerAchieved={rightAllDone}
            centerId={strategyItems[0]?.id}
            segments={strategyItems.map((it) => ({
              id: it.id,
              label: it.ringLabel,
              achieved: isAchieved(it.id),
            }))}
            activeColor="#0F8A5F"
            focusedId={highlightId}
            onSelectId={scrollToFactor}
          />
        </div>

        {/* 底部项目摘要条（手机端上下排布，平板/桌面端横向对齐） */}
        <div className="flex flex-col items-start gap-2.5 border-t border-[#EDF2F7] pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
            <div>
              <span className="text-slate-400">客户：</span>
              <span className="font-semibold text-slate-900">{project.customerName}</span>
            </div>
            <div>
              <span className="text-slate-400">项目总预算：</span>
              <span className="font-bold tabular-nums text-slate-900">
                ¥{(project.expectedAmount / 10000).toFixed(2)}万
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-400">包含产品：</span>
              {productBadges.map((b, i) => (
                <span
                  key={`${b}-${i}`}
                  className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8]"
                >
                  {b}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${scoreStats.riskClass.badgeClass}`}
            >
              {scoreStats.riskClass.category === 'high_risk' && <AlertTriangle className="h-3 w-3" />}
              {scoreStats.riskClass.category === 'sprint' && <Zap className="h-3 w-3" />}
              {scoreStats.riskClass.category === 'signed' && <CheckCircle2 className="h-3 w-3" />}
              <span>
                {scoreStats.riskClass.tagLabel}
                {project.riskType !== '无风险' ? ` · ${project.riskType}` : ''}
              </span>
            </span>
            <span className="rounded-md bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
              {stageDisplayLabel}
            </span>
          </div>
        </div>
      </div>

      {/* 1、要素分析 */}
      {renderSectionTable(methodologyConfig.elementsSectionTitle, 'elements', elementsItems, 'blue')}

      {/* 2、趋赢力判断 */}
      {renderSectionTable(methodologyConfig.winForceSectionTitle, 'winForce', winForceItems, 'amber')}

      {/* 3、策略制定及下一步计划 */}
      {renderSectionTable(methodologyConfig.strategySectionTitle, 'strategy', strategyItems, 'emerald')}

      {/* 底部附件区（对齐图 10） */}
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-3.5 w-1 rounded-full bg-[#2356D8]" />
            <span className="text-[13px] font-bold text-slate-900">附件</span>
            <span className="text-[11px] tabular-nums text-slate-400">
              （{(project.analysisAttachments || []).length} 份）
            </span>
          </div>
          <label
            className={`oa-btn-brand h-8 cursor-pointer px-3 text-xs ${
              isClosed || uploadingFile ? 'pointer-events-none opacity-40' : ''
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>{uploadingFile ? '上传中...' : '上传附件'}</span>
            <input
              type="file"
              className="hidden"
              disabled={isClosed || uploadingFile}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleUploadAttachment(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {(project.analysisAttachments || []).length > 0 ? (
          <div className="mt-3 divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
            {(project.analysisAttachments || []).map((att) => (
              <div key={att.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                  <span title={att.name} className="truncate font-medium text-slate-800">{att.name}</span>
                  <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                    {att.size} · {att.uploadedAt}
                  </span>
                </div>
                {!isClosed && (
                  <button
                    type="button"
                    aria-label={`移除附件${att.name}`}
                    onClick={() =>
                      updateProject(project.id, {
                        analysisAttachments: (project.analysisAttachments || []).filter(
                          (x) => x.id !== att.id
                        ),
                      })
                    }
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-3 flex items-center justify-center gap-1.5 border-t border-dashed border-[#E2E8F0] py-4 text-slate-400">
            <FileText className="h-4 w-4" />
            <span>暂无附件</span>
          </div>
        )}
      </div>

      {/* 项目分析秘书诊断弹窗 */}
      <Modal
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        title={`项目分析秘书 · ${project.name}`}
        maxWidthClass="max-w-2xl"
        footer={
          <>
            <button type="button" onClick={() => setAssistantOpen(false)} className="oa-btn-ghost text-xs">
              关闭
            </button>
            <button
              type="button"
              disabled={isClosed}
              onClick={applyAssistantSuggestion}
              className="oa-btn-brand text-xs disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              一键填入风险、策略与计划
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[#F8FAFC] p-3 ring-1 ring-[#E2E8F0]">
            <span className="font-semibold text-slate-700">当前评分：</span>
            <span className="font-mono font-bold text-[#1D46B8]">
              {scoreStats.wScore}W{scoreStats.fScore}F
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${scoreStats.winLevel.cls}`}
            >
              {scoreStats.winLevel.label}
            </span>
            <span className="text-slate-500">
              待补齐项：{assistantSummary.missingElements.length + assistantSummary.missingForce.length} 项
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="rounded-xl border border-amber-200 bg-amber-50/45 p-3">
              <div className="font-bold text-[#92400E]">风险诊断建议</div>
              <p className="mt-1 leading-relaxed text-slate-700">{assistantSummary.suggestedRisk}</p>
            </div>
            <div className="rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/50 p-3">
              <div className="font-bold text-[#1D46B8]">赢单策略建议</div>
              <p className="mt-1 leading-relaxed text-slate-700">{assistantSummary.suggestedStrategy}</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/45 p-3">
              <div className="font-bold text-[#0F8A5F]">下一步动作建议</div>
              <p className="mt-1 leading-relaxed text-slate-700">{assistantSummary.suggestedPlan}</p>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
};
