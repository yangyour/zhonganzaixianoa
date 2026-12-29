import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, CalendarCheck2, Check, ChevronDown, FileCheck2, Settings2 } from 'lucide-react';
import {
  classifyProjectRisk,
  computeAnalysisWinScore,
  type CustomAnalysisItem,
  type SalesMethodologyConfig,
} from '@/config/salesMethodology';
import {
  downloadAnalysisAttachment,
  listAnalysisAttachments,
  saveProjectAnalysis,
  uploadProjectAttachment,
} from '@/services/api/methodology.api';
import { getTodayStr } from '@/utils/date';
import { useOAStore } from '@/store/OAStoreContext';
import type { ProjectAnalysisEntry, ProjectRecord } from '@/types/oa';
import { RemoteThreeRingDiagram } from './RemoteThreeRingDiagram';

export interface RemoteProjectAnalysisPanelProps {
  project: ProjectRecord;
  methodologyConfig: SalesMethodologyConfig;
  isClosed: boolean;
  onUpdateEntries: (
    nextEntries: Record<string, ProjectAnalysisEntry>,
    extraPatch?: Partial<ProjectRecord>
  ) => void;
  onSaved: (patch: Partial<ProjectRecord>) => void;
  onSyncPlanToDaily: (planText: string) => void;
  onOpenCustomize: (section?: 'elements' | 'winForce' | 'strategy') => void;
}

/**
 * 远程项目专用三环赢单分析工作板（确保 PostgreSQL 实机项目实时更新 xWyF 并直写 PUT /analysis）
 */
export const RemoteProjectAnalysisPanel: React.FC<RemoteProjectAnalysisPanelProps> = ({
  project,
  methodologyConfig,
  isClosed,
  onUpdateEntries,
  onSaved,
  onSyncPlanToDaily,
  onOpenCustomize,
}) => {
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [mobileOpenIds, setMobileOpenIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    const seen = new Set<string>();
    methodologyConfig.analysisItems.forEach((it) => {
      if (it.enabled && !seen.has(it.section)) {
        seen.add(it.section);
        init[it.id] = true;
      }
    });
    return init;
  });
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const pending = useRef(Promise.resolve());
  const changedFields = useRef<Partial<ProjectRecord>>({});
  const { pushToast, user, isFeatureEnabled } = useOAStore();
  const [attachments, setAttachments] = useState<Awaited<ReturnType<typeof listAnalysisAttachments>>>([]);
  const [attachmentRefresh, setAttachmentRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void listAnalysisAttachments(project.id, controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setAttachments(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) pushToast('附件列表读取失败', 'warning');
      });
    return () => controller.abort();
  }, [project.id, attachmentRefresh, pushToast]);
  const [uploading, setUploading] = useState(false);

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const result = await uploadProjectAttachment(project.id, file, user?.name);
      if (result.source !== 'remote') {
        pushToast('附件未上传，请检查文件或存储设置', 'warning');
        return;
      }
      setAttachmentRefresh((n) => n + 1);
      pushToast(`已上传「${result.data.name}」`, 'success');
    } finally {
      setUploading(false);
    }
  };

  const enabledItems = useMemo(
    () => methodologyConfig.analysisItems.filter((it) => it.enabled),
    [methodologyConfig.analysisItems]
  );
  const validItemIds = useMemo(
    () => new Set(methodologyConfig.analysisItems.map((it) => it.id)),
    [methodologyConfig.analysisItems]
  );

  const elementsItems = useMemo(() => enabledItems.filter((it) => it.section === 'elements'), [enabledItems]);
  const winForceItems = useMemo(() => enabledItems.filter((it) => it.section === 'winForce'), [enabledItems]);
  const strategyItems = useMemo(() => enabledItems.filter((it) => it.section === 'strategy'), [enabledItems]);

  const entries = project.analysisEntries || {};
  const isAchieved = (id: string) => Boolean(entries[id]?.achieved);

  const scoreStats = useMemo(() => {
    const score = computeAnalysisWinScore(methodologyConfig, entries);
    const riskClass = classifyProjectRisk(project.riskType, project.projectStatus, {
      winStatus: project.winStatus,
      wScore: score.wScore,
      fScore: score.fScore,
    });
    return { ...score, riskClass };
  }, [methodologyConfig, entries, project.riskType, project.projectStatus, project.winStatus]);

  const persistToBackend = async (nextEntries: Record<string, ProjectAnalysisEntry>) => {
    const sanitized: Record<string, ProjectAnalysisEntry> = {};
    Object.entries(nextEntries).forEach(([k, v]) => {
      if (validItemIds.has(k)) sanitized[k] = v;
    });
    const fields = { ...changedFields.current };
    setSaving(true);
    const task = pending.current.then(async () => {
      const result = await saveProjectAnalysis(project.id, {
        entries: sanitized,
        methodologyConfig,
        riskType: project.riskType,
        projectStatus: project.projectStatus,
      });
      setSaveFailed(result.source !== 'remote');
      if (result.source !== 'remote') {
        pushToast('分析未保存，请重试', 'warning');
      } else {
        onSaved({ analysisEntries: result.data.entries, ...fields });
        for (const key of Object.keys(fields) as (keyof ProjectRecord)[]) {
          if (changedFields.current[key] === fields[key]) delete changedFields.current[key];
        }
      }
    });
    pending.current = task;
    await task;
    if (pending.current === task) setSaving(false);
  };

  const scrollToRow = (id: string) => {
    setHighlightId(id);
    setMobileOpenIds((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      const mobileEl = document.getElementById(`remote-analysis-card-${project.id}-${id}`);
      const desktopEl = document.getElementById(`remote-analysis-row-${project.id}-${id}`);
      const el = mobileEl && mobileEl.offsetParent !== null ? mobileEl : desktopEl;
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1800);
  };

  const leftCore = elementsItems.find((it) => it.isCenterCore);
  const leftOuter = elementsItems.filter((it) => !it.isCenterCore);
  const midCore = winForceItems.find((it) => it.isCenterCore);
  const midOuter = winForceItems.filter((it) => !it.isCenterCore);
  const rightAllDone = strategyItems.length > 0 && strategyItems.every((it) => isAchieved(it.id));

  const renderSection = (
    title: string,
    sectionKey: 'elements' | 'winForce' | 'strategy',
    items: CustomAnalysisItem[],
    tone: 'blue' | 'amber' | 'emerald'
  ) => {
    const headerCls =
      tone === 'blue'
        ? 'bg-[#EEF3FF]/80 text-[#1D46B8]'
        : tone === 'amber'
        ? 'bg-amber-50/90 text-[#92400E]'
        : 'bg-emerald-50/85 text-[#0F8A5F]';
    const barCls = tone === 'blue' ? 'bg-[#2356D8]' : tone === 'amber' ? 'bg-[#D97706]' : 'bg-[#0F8A5F]';

    return (
      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className={`flex items-center justify-between gap-2 px-4 py-2.5 ${headerCls}`}>
          <div className="flex items-center gap-2">
            <span className={`h-3.5 w-1 rounded-full ${barCls}`} />
            <span className="text-[13px] font-bold">{title}</span>
          </div>
          {sectionKey === 'strategy' && (
            <label className="ml-auto inline-flex cursor-pointer items-center gap-1 text-[11px] font-medium">
              <FileCheck2 className="h-3 w-3" />
              {uploading ? '上传中...' : '上传分析附件'}
              <input
                type="file"
                className="sr-only"
                disabled={isClosed || uploading}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void upload(file);
                }}
              />
            </label>
          )}
          <button
            type="button"
            onClick={() => onOpenCustomize(sectionKey)}
            className="inline-flex items-center gap-1 rounded-md bg-white/85 px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-[#DCE3EE] transition hover:text-[#1D46B8]"
          >
            <Settings2 className="h-3 w-3" />
            编辑话术
          </button>
        </div>

        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {items.map((item) => {
            const rec = entries[item.id] || { content: '', achieved: false };
            const isOpen = Boolean(mobileOpenIds[item.id]);
            const isPlanRow = item.id === 'an-s-plan' || item.factorName.includes('计划');
            return (
              <div
                key={item.id}
                id={`remote-analysis-card-${project.id}-${item.id}`}
                className={highlightId === item.id ? 'bg-[#EEF3FF]/60' : 'bg-white'}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => setMobileOpenIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setMobileOpenIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                    }
                  }}
                  className="flex min-h-[50px] cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-[#1D46B8]">
                        {item.dimensionCode}
                      </span>
                      <span className="truncate text-[12.5px] font-bold text-slate-900">{item.factorName}</span>
                    </div>
                    {!isOpen && (
                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                        {rec.content?.trim() || item.guideQuestions[0] || item.placeholder || '点击展开录入'}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      disabled={isClosed}
                      aria-label={`${item.factorName}是否达成`}
                      onClick={() => {
                        const nextEntries: Record<string, ProjectAnalysisEntry> = {
                          ...entries,
                          [item.id]: { ...rec, achieved: !rec.achieved, updatedAt: getTodayStr() },
                        };
                        onUpdateEntries(nextEntries);
                        void persistToBackend(nextEntries);
                      }}
                      className={`inline-flex min-h-[28px] items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition disabled:opacity-40 ${
                        rec.achieved ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {rec.achieved && <Check className="h-3 w-3" />}
                      {rec.achieved ? '已达成' : '未达成'}
                    </button>
                    <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-[#2356D8]' : ''}`} />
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
                      <div className="space-y-2 border-t border-[#F1F5F9] bg-[#FAFBFD]/65 px-3.5 py-3">
                        <div className="space-y-0.5 text-[11px] leading-relaxed text-slate-500">
                          {item.guideQuestions.filter(Boolean).map((q, qi) => <div key={qi}>{q}</div>)}
                        </div>
                        {isPlanRow && isFeatureEnabled('synergy.dailyReport') && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              disabled={isClosed}
                              onClick={() => onSyncPlanToDaily(rec.content || project.nextPlan || '')}
                              className="inline-flex min-h-[30px] items-center gap-1 rounded-md bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8]"
                            >
                              <CalendarCheck2 className="h-3 w-3" />同步至日报
                            </button>
                          </div>
                        )}
                        <textarea
                          rows={3}
                          disabled={isClosed}
                          value={rec.content}
                          onChange={(e) => {
                            const val = e.target.value;
                            const nextEntries: Record<string, ProjectAnalysisEntry> = {
                              ...entries,
                              [item.id]: { ...rec, content: val, updatedAt: getTodayStr() },
                            };
                            const extra: Partial<ProjectRecord> = {};
                            if (item.id === 'an-s-strategy') extra.strategyPlan = val;
                            if (item.id === 'an-s-plan') extra.nextPlan = val;
                            if (item.id === 'an-s-risk') extra.riskDetail = val;
                            Object.assign(changedFields.current, extra);
                            onUpdateEntries(nextEntries, extra);
                          }}
                          onBlur={() => void persistToBackend(entries)}
                          aria-label={`${item.factorName}分析依据`}
                          placeholder={item.placeholder || '请录入分析依据...'}
                          className="oa-input min-h-[76px] resize-y bg-white py-1.5 text-xs"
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
          <table className="w-full min-w-[680px] border-collapse text-xs lg:min-w-[740px]">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFBFD] text-left text-[11px] font-semibold text-slate-500">
                <th className="w-[96px] border-r border-[#EDF2F7] px-3 py-2 text-center">维度</th>
                <th className="w-[40%] border-r border-[#EDF2F7] px-3.5 py-2">分析要素</th>
                <th className="border-r border-[#EDF2F7] px-3.5 py-2">信息录入</th>
                <th className="w-[96px] px-3 py-2 text-center">是否达成</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {items.map((item) => {
                const rec = entries[item.id] || { content: '', achieved: false };
                const isPlanRow = item.id === 'an-s-plan' || item.factorName.includes('计划');
                return (
                  <tr
                    key={item.id}
                    id={`remote-analysis-row-${project.id}-${item.id}`}
                    className={`align-top transition-colors ${highlightId === item.id ? 'bg-[#EEF3FF]/70' : 'bg-white hover:bg-[#FAFBFD]'}`}
                  >
                    <td className="border-r border-[#EDF2F7] bg-[#FAFBFD]/60 px-2.5 py-3 text-center align-middle">
                      <div className="text-sm font-bold text-[#2356D8]">{item.dimensionCode}</div>
                      <div className="mt-0.5 text-[10.5px] text-slate-500">{item.dimensionLabel}</div>
                    </td>
                    <td className="border-r border-[#EDF2F7] px-3.5 py-3">
                      <div className="font-bold text-slate-900">{item.factorName}</div>
                      <div className="mt-1 space-y-0.5 text-[11px] leading-relaxed text-slate-500">
                        {item.guideQuestions.filter(Boolean).map((q, qi) => <div key={qi}>{q}</div>)}
                      </div>
                    </td>
                    <td className="border-r border-[#EDF2F7] px-3 py-3">
                      {isPlanRow && isFeatureEnabled('synergy.dailyReport') && (
                        <div className="mb-1.5 flex justify-end">
                          <button
                            type="button"
                            disabled={isClosed}
                            onClick={() => onSyncPlanToDaily(rec.content || project.nextPlan || '')}
                            className="inline-flex items-center gap-1 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white disabled:opacity-40"
                          >
                            <CalendarCheck2 className="h-3 w-3" />同步至日报
                          </button>
                        </div>
                      )}
                      <textarea
                        rows={3}
                        disabled={isClosed}
                        value={rec.content}
                        onChange={(e) => {
                          const val = e.target.value;
                          const nextEntries: Record<string, ProjectAnalysisEntry> = {
                            ...entries,
                            [item.id]: { ...rec, content: val, updatedAt: getTodayStr() },
                          };
                          const extra: Partial<ProjectRecord> = {};
                          if (item.id === 'an-s-strategy') extra.strategyPlan = val;
                          if (item.id === 'an-s-plan') extra.nextPlan = val;
                          if (item.id === 'an-s-risk') extra.riskDetail = val;
                          Object.assign(changedFields.current, extra);
                          onUpdateEntries(nextEntries, extra);
                        }}
                        onBlur={() => void persistToBackend(entries)}
                        aria-label={`${item.factorName}分析依据`}
                        placeholder={item.placeholder || '请录入分析依据...'}
                        className="oa-input min-h-[76px] resize-y bg-[#FAFBFD] py-1.5 text-xs focus:bg-white"
                      />
                    </td>
                    <td className="px-3 py-3 text-center align-middle">
                      <button
                        type="button"
                        disabled={isClosed}
                        aria-label={`${item.factorName}是否达成`}
                        onClick={() => {
                          const nextEntries: Record<string, ProjectAnalysisEntry> = {
                            ...entries,
                            [item.id]: { ...rec, achieved: !rec.achieved, updatedAt: getTodayStr() },
                          };
                          onUpdateEntries(nextEntries);
                          void persistToBackend(nextEntries);
                        }}
                        className={`relative h-5 w-9 rounded-full transition-colors duration-200 disabled:opacity-40 ${rec.achieved ? 'bg-[#2356D8]' : 'bg-slate-300'}`}
                      >
                        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all duration-200 ${rec.achieved ? 'left-[18px]' : 'left-0.5'}`} />
                      </button>
                      <div className={`mt-1 text-[10.5px] font-semibold ${rec.achieved ? 'text-[#0F8A5F]' : 'text-slate-400'}`}>
                        {rec.achieved ? '已达成' : '未达成'}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="h-4 w-1 rounded-full bg-[#2356D8]" />
            <span className="text-sm font-bold text-slate-900">{methodologyConfig.methodologyName}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${scoreStats.winLevel.cls}`}>{scoreStats.winLevel.label}</span>
            <span className="font-mono text-xs font-bold tabular-nums text-[#2356D8]">{scoreStats.scoreLabel}</span>
            <span className="text-[11px] tabular-nums text-slate-400">已达成 {scoreStats.totalDone}/{scoreStats.totalCount}</span>
            {saveFailed && !saving && (
              <button type="button" className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-[#DC2626]" onClick={() => void persistToBackend(entries)}>重新保存分析</button>
            )}
            {saving && <span role="status" className="text-[11px] text-[#2356D8]">保存中...</span>}
          </div>
          <div className="flex items-center gap-2">
            <span className={`inline-flex items-center gap-1 rounded-md px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${scoreStats.riskClass.badgeClass}`}>{scoreStats.riskClass.tagLabel}</span>
            <button type="button" onClick={() => onOpenCustomize('elements')} className="oa-btn-ghost h-7 px-2.5 text-[11px]">
              <Settings2 className="h-3.5 w-3.5 text-[#2356D8]" />自定义方法论
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 place-items-center gap-4 py-4 sm:grid-cols-3 lg:flex lg:flex-row lg:items-center lg:justify-around lg:gap-3">
          <RemoteThreeRingDiagram
            title={methodologyConfig.elementsSectionTitle}
            doneCount={scoreStats.sectionProgress.elements.done}
            totalCount={scoreStats.sectionProgress.elements.total}
            centerCode={methodologyConfig.leftRingCenter.code}
            centerLabel={methodologyConfig.leftRingCenter.label}
            centerAchieved={leftCore ? isAchieved(leftCore.id) : false}
            centerId={leftCore?.id}
            segments={leftOuter.map((it) => ({ id: it.id, label: it.ringLabel, achieved: isAchieved(it.id) }))}
            activeColor="#2356D8"
            focusedId={highlightId}
            onSelectId={scrollToRow}
          />
          <ArrowRight className="hidden h-5 w-5 shrink-0 text-[#93B4FD] lg:block" />
          <RemoteThreeRingDiagram
            title={methodologyConfig.winForceSectionTitle}
            doneCount={scoreStats.sectionProgress.winForce.done}
            totalCount={scoreStats.sectionProgress.winForce.total}
            centerCode={methodologyConfig.midRingCenter.code}
            centerLabel={methodologyConfig.midRingCenter.label}
            centerAchieved={midCore ? isAchieved(midCore.id) : false}
            centerId={midCore?.id}
            segments={midOuter.map((it) => ({ id: it.id, label: it.ringLabel, achieved: isAchieved(it.id) }))}
            activeColor="#D97706"
            focusedId={highlightId}
            onSelectId={scrollToRow}
          />
          <ArrowRight className="hidden h-5 w-5 shrink-0 text-[#93B4FD] lg:block" />
          <RemoteThreeRingDiagram
            title={methodologyConfig.strategySectionTitle}
            doneCount={scoreStats.sectionProgress.strategy.done}
            totalCount={scoreStats.sectionProgress.strategy.total}
            centerCode={methodologyConfig.rightRingCenter.code}
            centerLabel={methodologyConfig.rightRingCenter.label}
            centerAchieved={rightAllDone}
            centerId={strategyItems[0]?.id}
            segments={strategyItems.map((it) => ({ id: it.id, label: it.ringLabel, achieved: isAchieved(it.id) }))}
            activeColor="#0F8A5F"
            focusedId={highlightId}
            onSelectId={scrollToRow}
          />
        </div>
      </div>

      {renderSection(methodologyConfig.elementsSectionTitle, 'elements', elementsItems, 'blue')}
      {renderSection(methodologyConfig.winForceSectionTitle, 'winForce', winForceItems, 'amber')}
      {renderSection(methodologyConfig.strategySectionTitle, 'strategy', strategyItems, 'emerald')}
      {attachments.length > 0 && (
        <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0] bg-white px-4">
          {attachments.map((file) => (
            <button
              type="button"
              key={file.id}
              onClick={() => void downloadAnalysisAttachment(project.id, file).catch(() => pushToast('附件下载失败，请重试', 'warning'))}
              className="flex w-full items-center gap-2 py-3 text-left text-[#2356D8] hover:text-[#1B44B0]"
            >
              <FileCheck2 className="h-4 w-4 shrink-0" />
              <span className="flex-1 truncate">{file.name}</span>
              <span className="text-slate-500">{Math.ceil(file.sizeBytes / 1024)} KB</span>
              下载
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
