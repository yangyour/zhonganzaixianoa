import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Compass,
  Lock,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { SegmentedTabs, SurfaceCard } from '@/components/ui/StripeKit';
import {
  HIGH_RISK_TYPES,
  METHODOLOGY_PRESETS,
  SPRINT_RISK_TYPES,
  cloneMethodologyConfig,
  enforceLockedSigningStage,
  type CustomAnalysisItem,
  type CustomStageCheckpoint,
  type MethodologyPresetId,
  type SalesMethodologyConfig,
  type StageGroupKind,
} from '@/config/salesMethodology';
import {
  getMethodologyConfig,
  resetMethodologyPreset,
  saveMethodologyConfig,
} from '@/services/api/methodology.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

import type { ProjectStageName } from '@/config/salesSevenSteps';

export type MethodologyTabKey = 'preset' | 'stages' | 'analysis' | 'options';

interface MethodologyConfigPanelProps {
  initialTab?: MethodologyTabKey;
  initialStageKey?: Exclude<ProjectStageName, '丢单/取消'>;
  initialAnalysisSection?: 'elements' | 'winForce' | 'strategy';
  compact?: boolean;
  onSaved?: () => void;
}

export const MethodologyConfigPanel: React.FC<MethodologyConfigPanelProps> = ({
  initialTab = 'analysis',
  initialStageKey,
  initialAnalysisSection,
  compact = false,
  onSaved,
}) => {
  const {
    methodologyConfig,
    updateMethodologyConfig,
    applyMethodologyPreset,
    resetMethodologyConfig,
  } = useOAStore();

  const [tab, setTab] = useState<MethodologyTabKey>(initialTab);
  const [draft, setDraft] = useState<SalesMethodologyConfig>(() =>
    enforceLockedSigningStage(cloneMethodologyConfig(methodologyConfig))
  );
  const [saving, setSaving] = useState(false);
  const [selectedStageIdx, setSelectedStageIdx] = useState(() => {
    if (!initialStageKey) return 0;
    const found = methodologyConfig.stages.findIndex((s) => s.stageKey === initialStageKey);
    return found >= 0 ? found : 0;
  });
  const [analysisSectionFilter, setAnalysisSectionFilter] = useState<'elements' | 'winForce' | 'strategy'>(
    initialAnalysisSection || 'elements'
  );
  const [newOptionInputs, setNewOptionInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    setDraft(enforceLockedSigningStage(cloneMethodologyConfig(methodologyConfig)));
  }, [methodologyConfig]);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const controller = new AbortController();
    void getMethodologyConfig(methodologyConfig, controller.signal)
      .then((res) => {
        if (res.source === 'remote') {
          setDraft(enforceLockedSigningStage(res.data));
        }
      })
      .catch(() => {
        // ignore abort or fallback silently
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!initialStageKey) return;
    const idx = methodologyConfig.stages.findIndex((s) => s.stageKey === initialStageKey);
    if (idx >= 0) setSelectedStageIdx(idx);
  }, [initialStageKey, methodologyConfig.stages]);

  useEffect(() => {
    if (initialAnalysisSection) setAnalysisSectionFilter(initialAnalysisSection);
  }, [initialAnalysisSection]);

  const activeStage = draft.stages[selectedStageIdx] || draft.stages[0];

  const isDirty = useMemo(
    () =>
      JSON.stringify({ ...draft, updatedAt: '' }) !==
      JSON.stringify({ ...enforceLockedSigningStage(methodologyConfig), updatedAt: '' }),
    [draft, methodologyConfig]
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const sanitized = enforceLockedSigningStage(draft);
      const res = await saveMethodologyConfig(sanitized);
      updateMethodologyConfig(() => cloneMethodologyConfig(res.data));
      setDraft(cloneMethodologyConfig(res.data));
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const handlePresetPick = async (presetId: MethodologyPresetId) => {
    setSaving(true);
    try {
      const res = await resetMethodologyPreset(presetId);
      applyMethodologyPreset(presetId);
      if (res.source === 'remote') {
        updateMethodologyConfig(() => cloneMethodologyConfig(res.data));
      }
      setDraft(cloneMethodologyConfig(res.data));
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    setSaving(true);
    try {
      const res = await resetMethodologyPreset('c631s');
      resetMethodologyConfig();
      setDraft(cloneMethodologyConfig(res.data));
    } finally {
      setSaving(false);
    }
  };

  const updateStageAt = (idx: number, patch: Partial<SalesMethodologyConfig['stages'][number]>) => {
    setDraft((prev) => ({
      ...prev,
      stages: prev.stages.map((st, i) => (i === idx && !st.locked ? { ...st, ...patch } : st)),
    }));
  };

  const updateCheckpoint = (stageIdx: number, cpId: string, patch: Partial<CustomStageCheckpoint>) => {
    setDraft((prev) => ({
      ...prev,
      stages: prev.stages.map((st, i) =>
        i === stageIdx && !st.locked
          ? {
              ...st,
              checkpoints: st.checkpoints.map((cp) => (cp.id === cpId ? { ...cp, ...patch } : cp)),
            }
          : st
      ),
    }));
  };

  const addCheckpoint = (stageIdx: number) => {
    const newCp: CustomStageCheckpoint = {
      id: `cp-custom-${Date.now()}`,
      title: '新增推进要点',
      question: '请填写本要点的核查问题？',
      guideTitle: '推进指引',
      guideBullets: ['填写判断依据或关键动作'],
      quickTags: ['已确认'],
      required: false,
    };
    setDraft((prev) => ({
      ...prev,
      stages: prev.stages.map((st, i) =>
        i === stageIdx && !st.locked ? { ...st, checkpoints: [...st.checkpoints, newCp] } : st
      ),
    }));
  };

  const removeCheckpoint = (stageIdx: number, cpId: string) => {
    setDraft((prev) => ({
      ...prev,
      stages: prev.stages.map((st, i) =>
        i === stageIdx && !st.locked
          ? { ...st, checkpoints: st.checkpoints.filter((cp) => cp.id !== cpId) }
          : st
      ),
    }));
  };

  const updateAnalysisItem = (itemId: string, patch: Partial<CustomAnalysisItem>) => {
    setDraft((prev) => ({
      ...prev,
      analysisItems: prev.analysisItems.map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
    }));
  };

  const addAnalysisItem = (section: CustomAnalysisItem['section']) => {
    const defaultDim =
      section === 'elements'
        ? { code: '6', label: '理清要素' }
        : section === 'winForce'
        ? { code: '3(F)', label: '趋赢力' }
        : { code: 'S', label: 'Strategy' };
    const nextItem: CustomAnalysisItem = {
      id: `an-custom-${Date.now()}`,
      section,
      dimensionCode: defaultDim.code,
      dimensionLabel: defaultDim.label,
      factorName: '自定义分析要素',
      ringLabel: '自定义',
      guideQuestions: ['1. 请填写符合本公司业务模式的引导问题'],
      placeholder: '请录入相关分析内容...',
      enabled: true,
    };
    setDraft((prev) => ({
      ...prev,
      analysisItems: [...prev.analysisItems, nextItem],
    }));
  };

  const removeAnalysisItem = (itemId: string) => {
    setDraft((prev) => ({
      ...prev,
      analysisItems: prev.analysisItems.filter((it) => it.id !== itemId),
    }));
  };

  const addOptionTag = (key: keyof SalesMethodologyConfig['options']) => {
    const val = (newOptionInputs[key] || '').trim();
    if (!val) return;
    setDraft((prev) => {
      const list = prev.options[key];
      if (list.includes(val)) return prev;
      return {
        ...prev,
        options: {
          ...prev.options,
          [key]: [...list, val],
        },
      };
    });
    setNewOptionInputs((prev) => ({ ...prev, [key]: '' }));
  };

  const removeOptionTag = (key: keyof SalesMethodologyConfig['options'], val: string) => {
    setDraft((prev) => ({
      ...prev,
      options: {
        ...prev.options,
        [key]: prev.options[key].filter((x) => x !== val),
      },
    }));
  };

  const visibleAnalysisItems = draft.analysisItems.filter(
    (it) => it.section === analysisSectionFilter
  );

  return (
    <div className={compact ? 'space-y-4 text-xs' : 'space-y-4 p-6 text-xs'}>
      {/* 顶部单行导航与全局保存 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <SegmentedTabs
          layoutId={compact ? 'method-drawer-tab' : 'method-admin-tab'}
          value={tab}
          onChange={(v) => setTab(v as MethodologyTabKey)}
          options={[
            { value: 'preset', label: '方法论模板' },
            { value: 'stages', label: '阶段与要点', count: draft.stages.length },
            { value: 'analysis', label: '项目分析话术', count: draft.analysisItems.filter((i) => i.enabled).length },
            { value: 'options', label: '诊断提示与选项' },
          ]}
        />

        <div className="flex items-center gap-2">
          {isDirty && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />
              未保存
            </span>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetDefault()}
            className="oa-btn-ghost h-8 px-2.5 text-xs disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            恢复默认
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="oa-btn-brand h-8 px-3.5 text-xs disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? '保存中...' : '保存并生效'}
          </button>
        </div>
      </div>

      {/* Tab 1：方法论预设模板与基础命名 */}
      {tab === 'preset' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {(Object.values(METHODOLOGY_PRESETS) as (typeof METHODOLOGY_PRESETS)[MethodologyPresetId][]).map(
              (preset) => {
                const active = draft.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handlePresetPick(preset.id)}
                    className={`rounded-xl border p-4 text-left transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF]/65 ring-1 ring-[#2356D8]'
                        : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-bold text-slate-900">{preset.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          active
                            ? 'bg-[#2356D8] text-white'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {active ? '当前使用' : preset.tag}
                      </span>
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-slate-500">
                      {preset.summary}
                    </p>
                  </button>
                );
              }
            )}
          </div>

          <SurfaceCard title="企业自定义名称与预警阈值" icon={<Compass className="h-3.5 w-3.5" />} tone="brand">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">项目分析方法论名称</label>
                <input
                  value={draft.methodologyName}
                  onChange={(e) => setDraft((p) => ({ ...p, methodologyName: e.target.value }))}
                  placeholder="如：C631S 赢单分析 / 公司大单打法"
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">阶段停留分析会阈值（天）</label>
                <input
                  type="number"
                  min={1}
                  value={draft.stageWarnDays}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, stageWarnDays: Math.max(1, Number(e.target.value) || 14) }))
                  }
                  className="oa-input tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">阶段停留平台会升级阈值（天）</label>
                <input
                  type="number"
                  min={1}
                  value={draft.stageEscalationDays}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      stageEscalationDays: Math.max(1, Number(e.target.value) || 30),
                    }))
                  }
                  className="oa-input tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">第 1 板块标题</label>
                <input
                  value={draft.elementsSectionTitle}
                  onChange={(e) => setDraft((p) => ({ ...p, elementsSectionTitle: e.target.value }))}
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">第 2 板块标题</label>
                <input
                  value={draft.winForceSectionTitle}
                  onChange={(e) => setDraft((p) => ({ ...p, winForceSectionTitle: e.target.value }))}
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">第 3 板块标题</label>
                <input
                  value={draft.strategySectionTitle}
                  onChange={(e) => setDraft((p) => ({ ...p, strategySectionTitle: e.target.value }))}
                  className="oa-input"
                />
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-600">左环中心（代号 / 名称）</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={draft.leftRingCenter.code}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        leftRingCenter: { ...p.leftRingCenter, code: e.target.value },
                      }))
                    }
                    placeholder="如 C"
                    className="oa-input font-mono"
                  />
                  <input
                    value={draft.leftRingCenter.label}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        leftRingCenter: { ...p.leftRingCenter, label: e.target.value },
                      }))
                    }
                    placeholder="如 Coach"
                    className="oa-input"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">中环中心（代号 / 名称）</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={draft.midRingCenter.code}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        midRingCenter: { ...p.midRingCenter, code: e.target.value },
                      }))
                    }
                    placeholder="如 最高"
                    className="oa-input"
                  />
                  <input
                    value={draft.midRingCenter.label}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        midRingCenter: { ...p.midRingCenter, label: e.target.value },
                      }))
                    }
                    placeholder="如 决策人"
                    className="oa-input"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">右环中心（代号 / 名称）</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={draft.rightRingCenter.code}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        rightRingCenter: { ...p.rightRingCenter, code: e.target.value },
                      }))
                    }
                    placeholder="如 S"
                    className="oa-input font-mono"
                  />
                  <input
                    value={draft.rightRingCenter.label}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        rightRingCenter: { ...p.rightRingCenter, label: e.target.value },
                      }))
                    }
                    placeholder="如 Strategy"
                    className="oa-input"
                  />
                </div>
              </div>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* Tab 2：销售推进 7 步阶段与检查要点自定义 */}
      {tab === 'stages' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {draft.stages.map((st, idx) => {
              const active = idx === selectedStageIdx;
              return (
                <button
                  key={st.stageKey}
                  type="button"
                  onClick={() => setSelectedStageIdx(idx)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    active
                      ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#2356D8]'
                      : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#9BB8FD]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="rounded bg-white/90 px-1.5 py-0.5 font-semibold text-[#2356D8] ring-1 ring-[#DCE7FE]">
                      {st.groupLabel}
                    </span>
                    <span className="font-mono text-slate-400">{st.winRate}%</span>
                  </div>
                  <div className="mt-1.5 truncate font-bold text-slate-900">
                    {st.locked ? st.title : `${st.code} ${st.title}`}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[10.5px] text-slate-400">
                    <span>{st.checkpoints.length} 项要点</span>
                    {st.locked && <Lock className="h-3 w-3 text-emerald-600" />}
                  </div>
                </button>
              );
            })}
          </div>

          {activeStage && (
            <SurfaceCard
              title={`${activeStage.locked ? '' : `${activeStage.code} `}${activeStage.title}（${activeStage.winRate}%）`}
              badge={activeStage.locked ? '签约终点 · 锁定不可删改' : `${activeStage.groupLabel}阶段`}
              tone={activeStage.locked ? 'emerald' : 'brand'}
              extra={
                !activeStage.locked && (
                  <button
                    type="button"
                    onClick={() => addCheckpoint(selectedStageIdx)}
                    className="oa-btn-subtle h-7 px-2.5 text-[11px]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新增推进要点
                  </button>
                )
              }
            >
              <div className="space-y-4">
                {activeStage.locked && (
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[11.5px] font-medium text-[#0F8A5F]">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>第 7 步「合同签约 (100%)」已锁定，不可删除或修改。</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">所属分类</label>
                    <select
                      disabled={activeStage.locked}
                      value={activeStage.groupLabel}
                      onChange={(e) =>
                        updateStageAt(selectedStageIdx, {
                          groupLabel: e.target.value as StageGroupKind,
                        })
                      }
                      className="oa-input disabled:bg-slate-50"
                    >
                      <option value="线索">线索</option>
                      <option value="商机">商机</option>
                      <option value="项目">项目</option>
                      <option value="签约">签约</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">阶段编号</label>
                    <input
                      disabled={activeStage.locked}
                      value={activeStage.code}
                      onChange={(e) => updateStageAt(selectedStageIdx, { code: e.target.value })}
                      className="oa-input font-mono disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">阶段名称</label>
                    <input
                      disabled={activeStage.locked}
                      value={activeStage.title}
                      onChange={(e) => updateStageAt(selectedStageIdx, { title: e.target.value })}
                      className="oa-input disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">赢率权重 (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={99}
                      disabled={activeStage.locked}
                      value={activeStage.winRate}
                      onChange={(e) =>
                        updateStageAt(selectedStageIdx, {
                          winRate: Math.min(99, Math.max(0, Number(e.target.value) || 0)),
                        })
                      }
                      className="oa-input tabular-nums disabled:bg-slate-50"
                    />
                  </div>
                </div>

                {/* 阶段下每条推进要点编辑 */}
                <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#E2E8F0]">
                  {activeStage.checkpoints.map((cp, cpIdx) => (
                    <div key={cp.id} className="space-y-2.5 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#EEF3FF] text-[10.5px] font-bold text-[#1D46B8]">
                            {cpIdx + 1}
                          </span>
                          <input
                            disabled={activeStage.locked}
                            value={cp.title}
                            onChange={(e) =>
                              updateCheckpoint(selectedStageIdx, cp.id, { title: e.target.value })
                            }
                            placeholder="要点标题"
                            className="oa-input h-8 w-56 py-1 font-semibold disabled:bg-slate-50"
                          />
                        </div>
                        <div className="flex items-center gap-3">
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-600">
                            <input
                              type="checkbox"
                              disabled={activeStage.locked}
                              checked={cp.required}
                              onChange={(e) =>
                                updateCheckpoint(selectedStageIdx, cp.id, {
                                  required: e.target.checked,
                                })
                              }
                              className="rounded border-[#CBD5E1] text-[#2356D8]"
                            />
                            推进必填
                          </label>
                          {!activeStage.locked && activeStage.checkpoints.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeCheckpoint(selectedStageIdx, cp.id)}
                              className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                              title="删除要点"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-500">核查问题</label>
                          <input
                            disabled={activeStage.locked}
                            value={cp.question}
                            onChange={(e) =>
                              updateCheckpoint(selectedStageIdx, cp.id, { question: e.target.value })
                            }
                            className="oa-input h-8 py-1 disabled:bg-slate-50"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-500">快捷标签（逗号分隔）</label>
                          <input
                            disabled={activeStage.locked}
                            value={cp.quickTags.join('，')}
                            onChange={(e) =>
                              updateCheckpoint(selectedStageIdx, cp.id, {
                                quickTags: e.target.value
                                  .split(/[,，]/)
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="oa-input h-8 py-1 disabled:bg-slate-50"
                          />
                        </div>
                        <div className="lg:col-span-2">
                          <label className="mb-1 block text-[11px] text-slate-500">
                            指引条目（每行一条）
                          </label>
                          <textarea
                            rows={2}
                            disabled={activeStage.locked}
                            value={cp.guideBullets.join('\n')}
                            onChange={(e) =>
                              updateCheckpoint(selectedStageIdx, cp.id, {
                                guideBullets: e.target.value
                                  .split('\n')
                                  .map((l) => l.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="oa-input py-1.5 text-[11.5px] disabled:bg-slate-50"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </SurfaceCard>
          )}
        </div>
      )}

      {/* Tab 3：项目分析 3 板块维度与引导问题全量自定义 */}
      {tab === 'analysis' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedTabs
              layoutId={compact ? 'method-an-sec-drawer' : 'method-an-sec-admin'}
              value={analysisSectionFilter}
              onChange={(v) => setAnalysisSectionFilter(v as typeof analysisSectionFilter)}
              options={[
                {
                  value: 'elements',
                  label: draft.elementsSectionTitle,
                  count: draft.analysisItems.filter((i) => i.section === 'elements' && i.enabled).length,
                },
                {
                  value: 'winForce',
                  label: draft.winForceSectionTitle,
                  count: draft.analysisItems.filter((i) => i.section === 'winForce' && i.enabled).length,
                },
                {
                  value: 'strategy',
                  label: draft.strategySectionTitle,
                  count: draft.analysisItems.filter((i) => i.section === 'strategy' && i.enabled).length,
                },
              ]}
            />

            <button
              type="button"
              onClick={() => addAnalysisItem(analysisSectionFilter)}
              className="oa-btn-subtle h-8 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增分析要素
            </button>
          </div>

          <div className="space-y-3">
            {visibleAnalysisItems.map((item) => (
              <div
                key={item.id}
                className={`rounded-xl border bg-white p-4 transition ${
                  item.enabled ? 'border-[#E2E8F0]' : 'border-dashed border-slate-300 opacity-65'
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-[#EEF3FF] px-2 py-0.5 font-mono text-[11px] font-bold text-[#1D46B8]">
                      {item.dimensionCode}
                    </span>
                    <span className="font-bold text-slate-900">{item.factorName}</span>
                    {item.isCenterCore && (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-[#3730A3]">
                        环形中心核
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => updateAnalysisItem(item.id, { enabled: !item.enabled })}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                        item.enabled
                          ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {item.enabled ? <Check className="h-3 w-3" /> : null}
                      {item.enabled ? '已启用' : '已停用'}
                    </button>
                    {!item.isCenterCore && (
                      <button
                        type="button"
                        onClick={() => removeAnalysisItem(item.id)}
                        className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                        title="删除要素"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">维度代号</label>
                    <input
                      value={item.dimensionCode}
                      onChange={(e) => updateAnalysisItem(item.id, { dimensionCode: e.target.value })}
                      className="oa-input h-8 py-1 font-mono"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">维度名称</label>
                    <input
                      value={item.dimensionLabel}
                      onChange={(e) => updateAnalysisItem(item.id, { dimensionLabel: e.target.value })}
                      className="oa-input h-8 py-1"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">要素全称</label>
                    <input
                      value={item.factorName}
                      onChange={(e) => updateAnalysisItem(item.id, { factorName: e.target.value })}
                      className="oa-input h-8 py-1 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500">环形图短标签</label>
                    <input
                      value={item.ringLabel}
                      onChange={(e) => updateAnalysisItem(item.id, { ringLabel: e.target.value })}
                      className="oa-input h-8 py-1"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-4">
                    <label className="mb-1 block text-[11px] text-slate-500">
                      引导话术（每行一条）
                    </label>
                    <textarea
                      rows={3}
                      value={item.guideQuestions.join('\n')}
                      onChange={(e) =>
                        updateAnalysisItem(item.id, {
                          guideQuestions: e.target.value.split('\n'),
                        })
                      }
                      className="oa-input py-1.5 text-[11.5px] leading-relaxed"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-4">
                    <label className="mb-1 block text-[11px] text-slate-500">输入框提示文案</label>
                    <input
                      value={item.placeholder}
                      onChange={(e) => updateAnalysisItem(item.id, { placeholder: e.target.value })}
                      className="oa-input h-8 py-1"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 4：项目诊断引导语 & 销售常用业务选项自定义 */}
      {tab === 'options' && (
        <div className="space-y-4">
          <SurfaceCard title="项目背景与项目诊断引导语" icon={<Sparkles className="h-3.5 w-3.5" />} tone="brand">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600">「项目背景」提示语</label>
                <input
                  value={draft.diagnosisPrompts.backgroundHint}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      diagnosisPrompts: { ...p.diagnosisPrompts, backgroundHint: e.target.value },
                    }))
                  }
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">「项目风险」提示语</label>
                <input
                  value={draft.diagnosisPrompts.riskHint}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      diagnosisPrompts: { ...p.diagnosisPrompts, riskHint: e.target.value },
                    }))
                  }
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">「策略」提示语</label>
                <input
                  value={draft.diagnosisPrompts.strategyHint}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      diagnosisPrompts: { ...p.diagnosisPrompts, strategyHint: e.target.value },
                    }))
                  }
                  className="oa-input"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">「下一步计划」提示语</label>
                <input
                  value={draft.diagnosisPrompts.nextPlanHint}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      diagnosisPrompts: { ...p.diagnosisPrompts, nextPlanHint: e.target.value },
                    }))
                  }
                  className="oa-input"
                />
              </div>
            </div>
          </SurfaceCard>

          <SurfaceCard title="客户分层自定义名称" icon={<Compass className="h-3.5 w-3.5" />} tone="brand">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(['明星客户', '金牛客户', '潜力客户', '常规客户'] as const).map((tierKey) => (
                <div key={tierKey}>
                  <label className="mb-1 block text-[11px] font-medium text-slate-500">
                    原「{tierKey}」显示为
                  </label>
                  <input
                    value={draft.tierLabels?.[tierKey] ?? tierKey}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        tierLabels: {
                          明星客户: p.tierLabels?.明星客户 ?? '明星客户',
                          金牛客户: p.tierLabels?.金牛客户 ?? '金牛客户',
                          潜力客户: p.tierLabels?.潜力客户 ?? '潜力客户',
                          常规客户: p.tierLabels?.常规客户 ?? '常规客户',
                          [tierKey]: e.target.value,
                        },
                      }))
                    }
                    className="oa-input h-8 py-1 text-xs"
                  />
                </div>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard title="自定义业务选项字典" icon={<SlidersHorizontal className="h-3.5 w-3.5" />} tone="emerald">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {(
                [
                  { key: 'riskTypes', label: '项目风险类型' },
                  { key: 'productLineGroups', label: '产品线归属分组' },
                  { key: 'salesScenes', label: '销售场景标签' },
                  { key: 'lossReasons', label: '标准丢单原因' },
                  { key: 'customerSources', label: '客户与线索来源' },
                ] as const
              ).map(({ key, label }) => (
                <div key={key} className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
                  <div className="mb-2 font-semibold text-slate-800">{label}</div>
                  <div className="mb-2.5 flex flex-wrap gap-1.5">
                    {draft.options[key].map((tag) => {
                      const isHighRisk =
                        key === 'riskTypes' && (HIGH_RISK_TYPES as readonly string[]).includes(tag);
                      const isSprintRisk =
                        key === 'riskTypes' && (SPRINT_RISK_TYPES as readonly string[]).includes(tag);
                      return (
                        <span
                          key={tag}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                            isHighRisk
                              ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                              : isSprintRisk
                              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                              : 'bg-white text-slate-700 ring-[#DCE3EE]'
                          }`}
                        >
                          <span>{tag}</span>
                          {isHighRisk && (
                            <span className="text-[9.5px] font-semibold opacity-80">高风险</span>
                          )}
                          {isSprintRisk && (
                            <span className="text-[9.5px] font-semibold opacity-80">冲刺</span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeOptionTag(key, tag)}
                            aria-label={`移除 ${tag}`}
                            className="ml-0.5 text-slate-400 hover:text-[#DC2626]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      value={newOptionInputs[key] || ''}
                      onChange={(e) =>
                        setNewOptionInputs((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addOptionTag(key);
                        }
                      }}
                      placeholder={`新增${label}...`}
                      className="oa-input h-8 flex-1 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => addOptionTag(key)}
                      className="oa-btn-subtle h-8 shrink-0 px-2.5 text-xs"
                    >
                      添加
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </SurfaceCard>
        </div>
      )}
    </div>
  );
};

interface MethodologyConfigDrawerProps {
  open: boolean;
  onClose: () => void;
  initialTab?: MethodologyTabKey;
  initialStageKey?: Exclude<ProjectStageName, '丢单/取消'>;
  initialAnalysisSection?: 'elements' | 'winForce' | 'strategy';
}

export const MethodologyConfigDrawer: React.FC<MethodologyConfigDrawerProps> = ({
  open,
  onClose,
  initialTab = 'analysis',
  initialStageKey,
  initialAnalysisSection,
}) => {
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="销售方法论与流程自定义"
      tone="brand"
      widthClass="max-w-5xl"
    >
      <MethodologyConfigPanel
        initialTab={initialTab}
        initialStageKey={initialStageKey}
        initialAnalysisSection={initialAnalysisSection}
        compact
        onSaved={onClose}
      />
    </Drawer>
  );
};
