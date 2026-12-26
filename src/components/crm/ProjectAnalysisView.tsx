import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  CalendarCheck2,
  FileText,
  Info,
  Paperclip,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { useOAStore } from '@/store/OAStoreContext';
import type { CustomAnalysisItem } from '@/config/salesMethodology';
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
  centerCode: string;
  centerLabel: string;
  centerAchieved: boolean;
  centerId?: string;
  segments: RingSegment[];
  activeColor: string;
  onSelectId: (id: string) => void;
}> = ({
  centerCode,
  centerLabel,
  centerAchieved,
  centerId,
  segments,
  activeColor,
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
  // 3 扇区起始 0° 对应右上/正下/左上；6 扇区从 -30° 居中对齐正上起始
  const startOffset = segments.length >= 6 ? -30 : 0;

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="h-[196px] w-[196px] shrink-0 select-none">
      {segments.map((seg, idx) => {
        const start = startOffset + idx * sliceSpan + gapDeg / 2;
        const end = startOffset + (idx + 1) * sliceSpan - gapDeg / 2;
        const mid = (start + end) / 2;
        const pos = polarToCartesian(cx, cy, labelR, mid);
        const path = describeArcSlice(cx, cy, innerR, outerR, start, end);
        const lines = splitRingLabel(seg.label, segments.length);
        return (
          <g
            key={seg.id}
            onClick={() => onSelectId(seg.id)}
            className="group cursor-pointer transition-opacity hover:opacity-85"
          >
            <title>{`${seg.label}（${seg.achieved ? '已达成' : '未达成'}）· 点击定位`}</title>
            <path
              d={path}
              fill={seg.achieved ? activeColor : '#E8EEF5'}
              stroke="#FFFFFF"
              strokeWidth={1.6}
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
        onClick={() => centerId && onSelectId(centerId)}
        className={centerId ? 'cursor-pointer' : ''}
      >
        <circle
          cx={cx}
          cy={cy}
          r={38}
          fill={centerAchieved ? activeColor : '#F1F5F9'}
          stroke="#FFFFFF"
          strokeWidth={2.8}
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
  );
};

export const ProjectAnalysisView: React.FC<ProjectAnalysisViewProps> = ({
  project,
  isClosed,
  onOpenCustomize,
}) => {
  const {
    methodologyConfig,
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

  // 动态计算 W / F 得分与赢率等级
  const scoreStats = useMemo(() => {
    const wItems = winForceItems.filter((it) => it.isCenterCore);
    const fItems = winForceItems.filter((it) => !it.isCenterCore);
    const wScore = wItems.filter((it) => isAchieved(it.id)).length;
    const fScore = fItems.filter((it) => isAchieved(it.id)).length;
    const totalDone = enabledItems.filter((it) => isAchieved(it.id)).length;

    let winLevel: { label: string; cls: string };
    if (wScore >= 1 && fScore >= 2) {
      winLevel = { label: '高赢率', cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200' };
    } else if (wScore >= 1 || fScore >= 2) {
      winLevel = { label: '中赢率', cls: 'bg-amber-50 text-[#B45309] ring-amber-200' };
    } else {
      winLevel = { label: '低赢率', cls: 'bg-rose-50 text-[#BE123C] ring-rose-200' };
    }

    const isHighRisk =
      ['技术风险', '资金风险', '流程风险', '客情风险'].includes(project.riskType) ||
      (wScore === 0 && fScore <= 1 && project.projectStatus === '跟单中');
    const projectTag =
      project.projectStatus === '签约'
        ? { label: '已签约项目', cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200' }
        : isHighRisk
        ? { label: '高风险项目', cls: 'bg-amber-50 text-[#B45309] ring-amber-200' }
        : { label: '冲刺项目', cls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]' };

    return { wScore, fScore, totalDone, totalCount: enabledItems.length, winLevel, projectTag };
  }, [winForceItems, enabledItems, entries, project.riskType, project.projectStatus]);

  const leftCore = elementsItems.find((it) => it.isCenterCore);
  const leftOuter = useMemo(() => {
    const raw = elementsItems.filter((it) => !it.isCenterCore);
    // 默认按图 7 顺时针顺序（合作伙伴→流程→需求→决策链→技术认可→竞争对手）排布，自定义新增项顺延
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
    // 默认按图 7 顺时针：技术(右上) → 商务(正下) → 关系(左上)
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

  const stageMeta = methodologyConfig.stages.find((s) => s.stageKey === project.stage);
  const productBadges = useMemo(() => {
    const names = (project.productLines || []).map((l) => l.productLine).filter(Boolean);
    if (names.length > 0) return names;
    return [project.brand];
  }, [project.productLines, project.brand]);

  const scrollToFactor = (id: string) => {
    setHighlightId(id);
    const el = document.getElementById(`analysis-row-${project.id}-${id}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1800);
  };

  // 智能诊断缺口汇总（项目分析助手）
  const assistantSummary = useMemo(() => {
    const missingElements = elementsItems.filter((it) => !isAchieved(it.id));
    const missingForce = winForceItems.filter((it) => !isAchieved(it.id));
    const missingStrategy = strategyItems.filter((it) => !isAchieved(it.id));
    const suggestedRisk = missingElements.length
      ? `当前尚未达成：${missingElements.map((i) => i.factorName).join('、')}；重点排查${
          missingForce.length ? missingForce.map((i) => i.factorName).join('/') : '商务条款'
        }短板。`
      : '基础要素已全面清晰，重点盯紧招采节奏与交付边界。';
    const suggestedStrategy =
      scoreStats.wScore === 0
        ? '优先通过内部教练引荐高层决策人，强化差异化价值汇报，避免陷入纯低价竞争。'
        : '最高决策人已认可，聚焦锁定评标加分项与合理毛利条款，加快商务落章。';
    const suggestedPlan = `1）本周内补齐「${
      missingElements[0]?.factorName || missingForce[0]?.factorName || '签约商务确认'
    }」佐证材料；2）协同售前 ${project.preSalesOwner} 完成关键人汇报并输出确认纪要。`;

    return { missingElements, missingForce, missingStrategy, suggestedRisk, suggestedStrategy, suggestedPlan };
  }, [elementsItems, winForceItems, strategyItems, entries, scoreStats.wScore, project.preSalesOwner]);

  const applyAssistantSuggestion = () => {
    const riskItem = strategyItems.find((i) => i.id === 'an-s-risk') || strategyItems[0];
    const stratItem = strategyItems.find((i) => i.id === 'an-s-strategy') || strategyItems[1];
    const planItem = strategyItems.find((i) => i.id === 'an-s-plan') || strategyItems[2];
    if (riskItem) {
      updateProjectAnalysisEntry(project.id, riskItem.id, { content: assistantSummary.suggestedRisk });
    }
    if (stratItem) {
      updateProjectAnalysisEntry(project.id, stratItem.id, { content: assistantSummary.suggestedStrategy });
    }
    if (planItem) {
      updateProjectAnalysisEntry(project.id, planItem.id, { content: assistantSummary.suggestedPlan });
    }
    updateProject(project.id, {
      riskDetail: assistantSummary.suggestedRisk,
      strategyPlan: assistantSummary.suggestedStrategy,
      nextPlan: assistantSummary.suggestedPlan,
    });
    pushToast('已将分析建议同步写入风险、赢单策略与下一步计划', 'success');
    setAssistantOpen(false);
  };

  const handleUploadAttachment = (file: File) => {
    const nextAtt = {
      id: `att-${Date.now()}`,
      name: file.name,
      size: file.size > 1024 * 1024 ? `${(file.size / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`,
      uploadedAt: new Date().toISOString().slice(0, 10),
      uploader: user?.name || '向望俊',
    };
    updateProject(project.id, {
      analysisAttachments: [nextAtt, ...(project.analysisAttachments || [])],
    });
    pushToast(`已上传分析附件：${file.name}`, 'success');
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
            自定义此板块话术
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFBFD] text-left text-[11px] font-semibold text-slate-500">
                <th className="w-[104px] border-r border-[#EDF2F7] px-3 py-2 text-center">分析维度</th>
                <th className="w-[42%] border-r border-[#EDF2F7] px-3.5 py-2">分析要素</th>
                <th className="border-r border-[#EDF2F7] px-3.5 py-2">信息录入</th>
                <th className="w-[104px] px-3 py-2 text-center">目标是否达成</th>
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
                            <button
                              type="button"
                              disabled={isClosed}
                              onClick={() => {
                                const text = rec.content || project.nextPlan || '';
                                syncProjectNextPlanToDailyReport(project.id, text);
                              }}
                              className="inline-flex items-center gap-1 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white disabled:opacity-40"
                            >
                              <CalendarCheck2 className="h-3 w-3" />
                              同步至日报
                            </button>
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
                          placeholder={item.placeholder || '请录入'}
                          className="oa-input min-h-[88px] resize-y bg-[#FAFBFD] py-2 text-xs leading-relaxed focus:bg-white"
                        />
                      </td>

                      <td className="px-3 py-3 text-center align-middle">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isClosed}
                            onClick={() =>
                              updateProjectAnalysisEntry(project.id, item.id, {
                                achieved: !rec.achieved,
                              })
                            }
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
                          <span
                            title={rec.achieved ? '已达成，顶部环形图已点亮' : '未达成，点亮后将自动计入赢率得分'}
                            className="text-slate-400"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </span>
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
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
          <div className="relative flex flex-wrap items-center gap-2">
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
              onClick={() => setScoreTipOpen((v) => !v)}
              className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums text-slate-700 hover:text-[#2356D8]"
              title="点击查看得分计算说明"
            >
              <span>得分：{scoreStats.wScore}W{scoreStats.fScore}F</span>
              <Info className="h-3.5 w-3.5 text-slate-400" />
            </button>
            <span className="text-[11px] tabular-nums text-slate-400">
              （已达成 {scoreStats.totalDone}/{scoreStats.totalCount} 项）
            </span>
            {scoreTipOpen && (
              <div className="absolute left-0 top-full z-20 mt-2 w-80 rounded-xl border border-[#DCE3EE] bg-white p-3 text-[11px] leading-relaxed text-slate-600 shadow-lg">
                <div className="font-semibold text-slate-900">赢率得分规则</div>
                <div className="mt-1">
                  • <strong>W</strong> = 决定力（最高决策人）达成数；<strong>F</strong> = 趋赢力（关系/技术/商务）达成数。
                </div>
                <div className="mt-0.5">
                  • 高赢率：≥1W2F；中赢率：≥1W 或 ≥2F；其余为低赢率。
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenCustomize('elements')}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />
              自定义方法论
            </button>
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gradient-to-r from-[#2356D8] to-[#4338CA] px-3.5 text-xs font-semibold text-white shadow-[0_2px_8px_rgba(35,86,216,0.28)] transition hover:opacity-95"
            >
              <Bot className="h-3.5 w-3.5" />
              <span>项目分析秘书</span>
            </button>
          </div>
        </div>

        {/* 三组串联环形图（C+6要素 → 最高决策人+3F → S策略） */}
        <div className="flex flex-col items-center justify-around gap-3 py-4 lg:flex-row">
          <SegmentedRingDiagram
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
            onSelectId={scrollToFactor}
          />

          <ArrowRight className="h-6 w-6 shrink-0 rotate-90 text-[#93B4FD] lg:rotate-0" />

          <SegmentedRingDiagram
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
            onSelectId={scrollToFactor}
          />

          <ArrowRight className="h-6 w-6 shrink-0 rotate-90 text-[#93B4FD] lg:rotate-0" />

          <SegmentedRingDiagram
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
            onSelectId={scrollToFactor}
          />
        </div>

        {/* 底部项目摘要条（对齐图 7 下部浅灰条） */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F8FAFC] px-4 py-3 ring-1 ring-inset ring-[#EDF2F7]">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
            <div>
              <span className="text-slate-400">客户：</span>
              <span className="font-semibold text-slate-900">{project.customerName}</span>
            </div>
            <div>
              <span className="text-slate-400">项目总预算：</span>
              <span className="font-bold tabular-nums text-slate-900">
                {(project.expectedAmount / 10000).toFixed(2)}w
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

          <div className="flex items-center gap-2">
            <span
              className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${scoreStats.projectTag.cls}`}
            >
              {scoreStats.projectTag.label}
            </span>
            <span className="rounded-md bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
              {stageMeta ? `${stageMeta.code} ${stageMeta.title}` : project.stage}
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
              isClosed ? 'pointer-events-none opacity-40' : ''
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>上传附件</span>
            <input
              type="file"
              className="hidden"
              disabled={isClosed}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleUploadAttachment(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>

        {(project.analysisAttachments || []).length > 0 ? (
          <div className="mt-3 divide-y divide-[#EDF2F7] rounded-lg border border-[#EDF2F7]">
            {(project.analysisAttachments || []).map((att) => (
              <div key={att.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                  <span className="truncate font-medium text-slate-800">{att.name}</span>
                  <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                    {att.size} · {att.uploadedAt}
                  </span>
                </div>
                {!isClosed && (
                  <button
                    type="button"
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
          <div className="mt-3 flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#DCE3EE] bg-[#FAFBFD] py-5 text-slate-400">
            <FileText className="h-4 w-4" />
            <span>暂无分析附件，可上传竞争分析表、POC 报告或高层拜访纪要</span>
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
