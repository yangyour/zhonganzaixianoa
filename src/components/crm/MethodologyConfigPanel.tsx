import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Popconfirm } from 'antd';
import {
  Check,
  ChevronDown,
  ChevronRight,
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
import { SegmentedTabs } from '@/components/ui/StripeKit';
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
  serializeMethodologyConfigForCompare,
} from '@/services/api/methodology.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

import type { ProjectStageName } from '@/config/salesSevenSteps';

export type MethodologyTabKey = 'preset' | 'stages' | 'analysis' | 'options';
type AnalysisSectionKey = 'elements' | 'winForce' | 'strategy';

interface MethodologyConfigPanelProps {
  initialTab?: MethodologyTabKey;
  initialStageKey?: Exclude<ProjectStageName, '丢单/取消'>;
  initialAnalysisSection?: AnalysisSectionKey;
  compact?: boolean;
  onSaved?: () => void;
}

/** 自适应高度文本域：自动随行数与换行撑开，杜绝多行引导话术纵向裁切 */
const AutoResizeTextarea: React.FC<
  Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows'> & {
    value: string;
    minRows?: number;
  }
> = ({ value, minRows = 3, className = '', ...rest }) => {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  const syncHeight = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const minHeight = minRows * 20 + 16;
    el.style.height = `${Math.max(el.scrollHeight + 4, minHeight)}px`;
  }, [minRows]);

  useLayoutEffect(() => {
    syncHeight();
  }, [value, syncHeight]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncHeight());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncHeight]);

  return (
    <textarea
      ref={ref}
      value={value}
      rows={minRows}
      className={`oa-input overflow-hidden resize-none py-2 text-[12px] leading-[1.6] ${className}`}
      {...rest}
    />
  );
};

export const MethodologyConfigPanel: React.FC<MethodologyConfigPanelProps> = ({
  initialTab = 'analysis',
  initialStageKey,
  initialAnalysisSection,
  compact = false,
  onSaved,
}) => {
  const {
    methodologyConfig,
    pushToast,
    updateMethodologyConfig,
    applyMethodologyPreset,
    resetMethodologyConfig,
  } = useOAStore();

  const [tab, setTab] = useState<MethodologyTabKey>(initialTab);
  const [draft, setDraft] = useState<SalesMethodologyConfig>(() =>
    enforceLockedSigningStage(cloneMethodologyConfig(methodologyConfig))
  );
  const [baselineSnapshot, setBaselineSnapshot] = useState<string>(() =>
    serializeMethodologyConfigForCompare(methodologyConfig)
  );
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(API_MODE === 'remote');
  const [loadFailed, setLoadFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [selectedStageIdx, setSelectedStageIdx] = useState(() => {
    if (!initialStageKey) return 0;
    const found = methodologyConfig.stages.findIndex((s) => s.stageKey === initialStageKey);
    return found >= 0 ? found : 0;
  });

  const defaultSection: AnalysisSectionKey = initialAnalysisSection || 'elements';
  const [openGroups, setOpenGroups] = useState<Record<AnalysisSectionKey, boolean>>({
    elements: defaultSection === 'elements',
    winForce: defaultSection === 'winForce',
    strategy: defaultSection === 'strategy',
  });
  const [openItemIds, setOpenItemIds] = useState<Record<string, boolean>>(() => {
    const initialItems = methodologyConfig.analysisItems.filter((it) => it.section === defaultSection);
    const map: Record<string, boolean> = {};
    initialItems.slice(0, 2).forEach((it) => {
      map[it.id] = true;
    });
    return map;
  });
  const [newOptionInputs, setNewOptionInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    const normalized = enforceLockedSigningStage(cloneMethodologyConfig(methodologyConfig));
    setDraft(normalized);
    setBaselineSnapshot(serializeMethodologyConfigForCompare(normalized));
  }, [methodologyConfig]);

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);
    void getMethodologyConfig(methodologyConfig, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source !== 'remote') {
          setLoadFailed(true);
          return;
        }
        const normalized = enforceLockedSigningStage(res.data);
        setDraft(normalized);
        setBaselineSnapshot(serializeMethodologyConfigForCompare(normalized));
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reload]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!initialStageKey) return;
    const idx = draft.stages.findIndex((s) => s.stageKey === initialStageKey);
    if (idx >= 0) setSelectedStageIdx(idx);
  }, [initialStageKey, draft.stages]);

  useEffect(() => {
    if (!initialAnalysisSection) return;
    setOpenGroups({
      elements: initialAnalysisSection === 'elements',
      winForce: initialAnalysisSection === 'winForce',
      strategy: initialAnalysisSection === 'strategy',
    });
    const groupItems = draft.analysisItems.filter((it) => it.section === initialAnalysisSection);
    setOpenItemIds((prev) => {
      const next = { ...prev };
      groupItems.slice(0, 2).forEach((it) => {
        next[it.id] = true;
      });
      return next;
    });
  }, [initialAnalysisSection]);

  const activeStage = draft.stages[selectedStageIdx] || draft.stages[0];

  const isDirty = useMemo(
    () => serializeMethodologyConfigForCompare(draft) !== baselineSnapshot,
    [draft, baselineSnapshot]
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const sanitized = enforceLockedSigningStage(draft);
      const res = await saveMethodologyConfig(sanitized);
      if (res.source === 'fallback') {
        pushToast('配置未保存，请核对权限后重试', 'warning');
        return;
      }
      const finalCfg = enforceLockedSigningStage(cloneMethodologyConfig(res.data));
      updateMethodologyConfig(() => cloneMethodologyConfig(finalCfg));
      setDraft(finalCfg);
      setBaselineSnapshot(serializeMethodologyConfigForCompare(finalCfg));
      onSaved?.();
    } finally {
      setSaving(false);
    }
  };

  const handlePresetPick = async (presetId: MethodologyPresetId) => {
    setSaving(true);
    try {
      const res = await resetMethodologyPreset(presetId);
      if (res.source === 'fallback') {
        pushToast('配置未保存，请核对权限后重试', 'warning');
        return;
      }
      const finalCfg = enforceLockedSigningStage(cloneMethodologyConfig(res.data));
      applyMethodologyPreset(presetId);
      setDraft(finalCfg);
      setBaselineSnapshot(serializeMethodologyConfigForCompare(finalCfg));
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    setSaving(true);
    try {
      const res = await resetMethodologyPreset('c631s');
      if (res.source === 'fallback') {
        pushToast('配置未保存，请核对权限后重试', 'warning');
        return;
      }
      const finalCfg = enforceLockedSigningStage(cloneMethodologyConfig(res.data));
      resetMethodologyConfig();
      setDraft(finalCfg);
      setBaselineSnapshot(serializeMethodologyConfigForCompare(finalCfg));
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

  const addAnalysisItem = (section: AnalysisSectionKey) => {
    const defaultDim =
      section === 'elements'
        ? { code: '6', label: '理清要素' }
        : section === 'winForce'
        ? { code: '3(F)', label: '趋赢力' }
        : { code: 'S', label: 'Strategy' };
    const id = `an-custom-${Date.now()}`;
    const nextItem: CustomAnalysisItem = {
      id,
      section,
      dimensionCode: defaultDim.code,
      dimensionLabel: defaultDim.label,
      factorName: '新增分析要素',
      ringLabel: '新增项',
      guideQuestions: ['1. 请填写引导问题'],
      placeholder: '请录入分析内容...',
      enabled: true,
    };
    setDraft((prev) => ({
      ...prev,
      analysisItems: [...prev.analysisItems, nextItem],
    }));
    setOpenGroups((prev) => ({ ...prev, [section]: true }));
    setOpenItemIds((prev) => ({ ...prev, [id]: true }));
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

  const toggleGroup = (section: AnalysisSectionKey) => {
    setOpenGroups((prev) => {
      const nextOpen = !prev[section];
      if (nextOpen) {
        const items = draft.analysisItems.filter((it) => it.section === section);
        setOpenItemIds((curr) => {
          const hasAnyOpen = items.some((it) => curr[it.id]);
          if (hasAnyOpen || items.length === 0) return curr;
          return { ...curr, [items[0].id]: true };
        });
      }
      return { ...prev, [section]: nextOpen };
    });
  };

  const toggleAllItemsInGroup = (section: AnalysisSectionKey, expand: boolean) => {
    const items = draft.analysisItems.filter((it) => it.section === section);
    setOpenItemIds((prev) => {
      const next = { ...prev };
      items.forEach((it) => {
        next[it.id] = expand;
      });
      return next;
    });
  };

  const analysisGroups: { key: AnalysisSectionKey; title: string; items: CustomAnalysisItem[] }[] = [
    {
      key: 'elements',
      title: draft.elementsSectionTitle,
      items: draft.analysisItems.filter((it) => it.section === 'elements'),
    },
    {
      key: 'winForce',
      title: draft.winForceSectionTitle,
      items: draft.analysisItems.filter((it) => it.section === 'winForce'),
    },
    {
      key: 'strategy',
      title: draft.strategySectionTitle,
      items: draft.analysisItems.filter((it) => it.section === 'strategy'),
    },
  ];

  const optionDictGroups: { key: keyof SalesMethodologyConfig['options']; label: string }[] = [
    { key: 'riskTypes', label: '项目风险类型' },
    { key: 'productLineGroups', label: '产品线分组' },
    { key: 'salesScenes', label: '销售场景标签' },
    { key: 'lossReasons', label: '丢单原因' },
    { key: 'customerSources', label: '客户与线索来源' },
  ];

  if (loading) return <div role="status" className="p-4 text-xs text-slate-500">正在读取销售方法论...</div>;
  if (loadFailed) return (
    <button type="button" className="oa-btn-ghost" onClick={() => setReload((n) => n + 1)}>
      加载失败，重新读取销售方法论
    </button>
  );

  return (
    <div className={`[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8] ${compact ? 'space-y-4 text-xs' : 'space-y-4 p-3.5 text-xs sm:p-5 lg:p-6'}`}>
      {/* 顶部单行导航与吸顶全局保存 */}
      <div className="sticky top-0 z-20 flex flex-col gap-2.5 rounded-xl border border-[#E2E8F0] bg-white/95 px-3.5 py-2.5 shadow-[0_2px_8px_rgba(15,23,42,0.05)] backdrop-blur-md lg:flex-row lg:items-center lg:justify-between sm:px-4">
        <div className="relative min-w-0">
          <div className="no-scrollbar -mx-1 overflow-x-auto pl-1 pr-7 sm:pr-1">
            <SegmentedTabs
              layoutId={compact ? 'method-drawer-tab' : 'method-admin-tab'}
              value={tab}
              onChange={(v) => setTab(v as MethodologyTabKey)}
              className="!flex-nowrap w-max"
              options={[
                { value: 'preset', label: '方法论模板' },
                { value: 'stages', label: '阶段与要点', count: draft.stages.length },
                {
                  value: 'analysis',
                  label: '项目分析话术',
                  count: draft.analysisItems.filter((i) => i.enabled).length,
                },
                { value: 'options', label: '诊断提示与选项' },
              ]}
            />
          </div>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white via-white/80 to-transparent sm:hidden"
          />
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 lg:w-auto lg:justify-end">
          {isDirty ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" />
              未保存
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F]">
              <Check className="h-3 w-3" />
              已同步
            </span>
          )}
          <div className="flex items-center gap-2">
            <Popconfirm
              title="恢复默认销售方法？"
              description="将替换当前配置和未保存的修改。"
              okText="恢复默认"
              cancelText="取消"
              onConfirm={handleResetDefault}
              disabled={saving}
            >
              <button type="button" disabled={saving} className="oa-btn-ghost min-h-[36px] px-2.5 text-xs disabled:opacity-40 sm:h-8 sm:min-h-0">
                <RotateCcw className="h-3.5 w-3.5" />
                恢复默认
              </button>
            </Popconfirm>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="oa-btn-brand min-h-[36px] px-3.5 text-xs disabled:opacity-60 sm:h-8 sm:min-h-0"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存中...' : '保存并生效'}
            </button>
          </div>
        </div>
      </div>

      {/* Tab 1：方法论预设模板与基础命名（单层白卡 + 细分割线） */}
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
                    aria-pressed={active} disabled={saving}
                    onClick={() => void handlePresetPick(preset.id)}
                    className={`rounded-xl border p-4 text-left transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF]/60 ring-1 ring-[#2356D8]'
                        : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-bold text-slate-900">{preset.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          active ? 'bg-[#2356D8] text-white' : 'bg-slate-100 text-slate-600'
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

          <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC] px-5 py-3">
              <Compass className="h-3.5 w-3.5 text-[#2356D8]" />
              <h3 className="text-[13px] font-semibold text-slate-900">名称与停留提醒</h3>
            </div>

            <div className="divide-y divide-[#EDF2F7]">
              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">方法论名称</label>
                  <input
                    value={draft.methodologyName}
                    onChange={(e) => setDraft((p) => ({ ...p, methodologyName: e.target.value }))}
                    aria-label="销售方法名称"
                    placeholder="如：C631S 赢单分析"
                    className="oa-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">停滞提醒天数</label>
                  <input
                    type="number"
                    min={1}
                    aria-label="停滞提醒天数"
                    value={draft.stageWarnDays}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, stageWarnDays: Math.max(1, Number(e.target.value) || 14) }))
                    }
                    className="oa-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">升级预警天数</label>
                  <input
                    type="number"
                    min={1}
                    aria-label="升级预警天数"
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
              </div>

              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">第 1 板块名称</label>
                  <input
                    value={draft.elementsSectionTitle}
                    onChange={(e) => setDraft((p) => ({ ...p, elementsSectionTitle: e.target.value }))}
                    className="oa-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">第 2 板块名称</label>
                  <input
                    value={draft.winForceSectionTitle}
                    onChange={(e) => setDraft((p) => ({ ...p, winForceSectionTitle: e.target.value }))}
                    className="oa-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">第 3 板块名称</label>
                  <input
                    value={draft.strategySectionTitle}
                    onChange={(e) => setDraft((p) => ({ ...p, strategySectionTitle: e.target.value }))}
                    className="oa-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">左环中心</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={draft.leftRingCenter.code}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          leftRingCenter: { ...p.leftRingCenter, code: e.target.value },
                        }))
                      }
                      placeholder="C"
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
                      placeholder="Coach"
                      className="oa-input"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">中环中心</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={draft.midRingCenter.code}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          midRingCenter: { ...p.midRingCenter, code: e.target.value },
                        }))
                      }
                      placeholder="最高"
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
                      placeholder="决策人"
                      className="oa-input"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1.5 block font-medium text-slate-600">右环中心</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={draft.rightRingCenter.code}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          rightRingCenter: { ...p.rightRingCenter, code: e.target.value },
                        }))
                      }
                      placeholder="S"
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
                      placeholder="Strategy"
                      className="oa-input"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Tab 2：销售推进 7 步阶段与检查要点（单层白卡 + 轻灰分区 + 细分割线，零套盒） */}
      {tab === 'stages' && (
        <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          {/* 顶部 7 步横条选择器（手机端单行横滑，平板/桌面等宽网格） */}
          <div className="no-scrollbar flex overflow-x-auto divide-x divide-[#EDF2F7] border-b border-[#EDF2F7] bg-[#F8FAFC] sm:grid sm:grid-cols-4 sm:overflow-visible lg:grid-cols-7">
            {draft.stages.map((st, idx) => {
              const active = idx === selectedStageIdx;
              return (
                <button
                  key={st.stageKey}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedStageIdx(idx)}
                  className={`relative min-w-[126px] shrink-0 px-3 py-3 text-left transition sm:min-w-0 sm:shrink ${
                    active
                      ? 'bg-white text-[#1D46B8]'
                      : 'bg-transparent text-slate-600 hover:bg-white/65'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className={`absolute inset-x-0 bottom-0 h-[2.5px] ${
                        st.locked ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                      }`}
                    />
                  )}
                  <div className="flex items-center justify-between gap-1 text-[10.5px]">
                    <span
                      className={`font-semibold ${
                        st.locked
                          ? 'text-[#0F8A5F]'
                          : active
                          ? 'text-[#2356D8]'
                          : 'text-slate-400'
                      }`}
                    >
                      {st.groupLabel}
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">{st.winRate}%</span>
                  </div>
                  <div
                    className={`mt-1 truncate text-[12.5px] font-bold ${
                      active ? 'text-slate-900' : 'text-slate-700'
                    }`}
                  >
                    {st.locked ? st.title : `${st.code} ${st.title}`}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10.5px] text-slate-400">
                    <span>{st.checkpoints.length} 项要点</span>
                    {st.locked && <Lock className="h-3.5 w-3.5 text-[#0F8A5F]" />}
                  </div>
                </button>
              );
            })}
          </div>

          {activeStage && (
            <>
              {/* 阶段属性区 */}
              <div className="border-b border-[#EDF2F7] px-5 py-4">
                <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-[14px] font-bold text-slate-900">
                      {activeStage.locked ? activeStage.title : `${activeStage.code} ${activeStage.title}`}
                    </h3>
                    <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-slate-600">
                      {activeStage.winRate}%
                    </span>
                    {activeStage.locked && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F]">
                        <Lock className="h-3 w-3" />
                        第 7 步签约终点已锁定，不可删改
                      </span>
                    )}
                  </div>

                  {!activeStage.locked && (
                    <button
                      type="button"
                      onClick={() => addCheckpoint(selectedStageIdx)}
                      className="oa-btn-subtle h-7 px-2.5 text-[11.5px]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      新增推进要点
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block font-medium text-slate-500">所属分类</label>
                    <select
                      disabled={activeStage.locked}
                      value={activeStage.groupLabel}
                      onChange={(e) =>
                        updateStageAt(selectedStageIdx, {
                          groupLabel: e.target.value as StageGroupKind,
                        })
                      }
                      className="oa-input h-8 py-1 text-xs disabled:bg-[#F8FAFC] disabled:text-slate-500"
                    >
                      <option value="线索">线索</option>
                      <option value="商机">商机</option>
                      <option value="项目">项目</option>
                      <option value="签约">签约</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-500">阶段编号</label>
                    <input
                      disabled={activeStage.locked}
                      value={activeStage.code}
                      onChange={(e) => updateStageAt(selectedStageIdx, { code: e.target.value })}
                      className="oa-input h-8 py-1 font-mono text-xs disabled:bg-[#F8FAFC] disabled:text-slate-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-500">阶段名称</label>
                    <input
                      disabled={activeStage.locked}
                      value={activeStage.title}
                      onChange={(e) => updateStageAt(selectedStageIdx, { title: e.target.value })}
                      className="oa-input h-8 py-1 text-xs disabled:bg-[#F8FAFC] disabled:text-slate-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-500">赢率权重 (%)</label>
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
                      className="oa-input h-8 py-1 text-xs tabular-nums disabled:bg-[#F8FAFC] disabled:text-slate-500"
                    />
                  </div>
                </div>
              </div>

              {/* 推进要点清单区 */}
              <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-5 py-2">
                <span className="text-[11.5px] font-semibold text-slate-600">
                  推进要点（{activeStage.checkpoints.length} 项）
                </span>
                <span className="text-[11px] tabular-nums text-slate-400">
                  必填 {activeStage.checkpoints.filter((c) => c.required).length} 项
                </span>
              </div>

              <div className="divide-y divide-[#EDF2F7]">
                {activeStage.checkpoints.map((cp, cpIdx) => (
                  <div key={cp.id} className="space-y-3 px-3.5 py-3.5 sm:px-5 sm:py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:flex-none">
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#EEF3FF] text-[10.5px] font-bold tabular-nums text-[#1D46B8]">
                          {cpIdx + 1}
                        </span>
                        <input
                          disabled={activeStage.locked}
                          value={cp.title}
                          onChange={(e) =>
                            updateCheckpoint(selectedStageIdx, cp.id, { title: e.target.value })
                          }
                          aria-label="检查要点标题"
                          placeholder="要点标题"
                          className="oa-input h-8 min-w-0 flex-1 py-1 text-xs font-semibold disabled:bg-[#F8FAFC] disabled:text-slate-500 sm:w-60 sm:flex-none"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-medium text-slate-600">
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
                            aria-label={`删除要点 ${cp.title}`}
                            onClick={() => removeCheckpoint(selectedStageIdx, cp.id)}
                            className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                            title="删除要点"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">核查问题</label>
                        <input
                          disabled={activeStage.locked}
                          value={cp.question}
                          onChange={(e) =>
                            updateCheckpoint(selectedStageIdx, cp.id, { question: e.target.value })
                          }
                          className="oa-input h-8 py-1 text-xs disabled:bg-[#F8FAFC] disabled:text-slate-500"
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
                          className="oa-input h-8 py-1 text-xs disabled:bg-[#F8FAFC] disabled:text-slate-500"
                        />
                      </div>
                      <div className="lg:col-span-2">
                        <label className="mb-1 block text-[11px] text-slate-500">
                          指引条目（每行一条）
                        </label>
                        <AutoResizeTextarea
                          minRows={2}
                          disabled={activeStage.locked}
                          value={cp.guideBullets.join('\n')}
                          onChange={(e) =>
                            updateCheckpoint(selectedStageIdx, cp.id, {
                              guideBullets: e.target.value.split('\n'),
                            })
                          }
                          className="disabled:bg-[#F8FAFC] disabled:text-slate-500"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* Tab 3：项目分析 14 条话术（三组可折叠手风琴 + 自适应高度文本域，绝不裁字） */}
      {tab === 'analysis' && (
        <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] divide-y divide-[#EDF2F7]">
          {analysisGroups.map((group) => {
            const isGroupOpen = Boolean(openGroups[group.key]);
            const enabledCount = group.items.filter((i) => i.enabled).length;
            const allItemsOpen = group.items.length > 0 && group.items.every((i) => openItemIds[i.id]);

            return (
              <div key={group.key}>
                {/* 分组手风琴头 */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isGroupOpen}
                  onClick={() => toggleGroup(group.key)}
                  onKeyDown={(e) => {
                    if (e.currentTarget !== e.target) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleGroup(group.key);
                    }
                  }}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] px-5 py-3 transition-colors hover:bg-[#F1F5F9]/80"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                        isGroupOpen ? 'rotate-0 text-[#2356D8]' : '-rotate-90'
                      }`}
                    />
                    <span className="text-[13px] font-bold text-slate-900">{group.title}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600 ring-1 ring-inset ring-[#E2E8F0]">
                      {enabledCount}/{group.items.length}
                    </span>
                    {!isGroupOpen && (
                      <span className="hidden truncate text-[11.5px] text-slate-400 md:inline">
                        {group.items.map((i) => i.factorName).join(' · ')}
                      </span>
                    )}
                  </div>

                  <div
                    className="flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {isGroupOpen && group.items.length > 1 && (
                      <button
                        type="button"
                        aria-expanded={allItemsOpen}
                        onClick={() => toggleAllItemsInGroup(group.key, !allItemsOpen)}
                        className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-white hover:text-[#2356D8]"
                      >
                        {allItemsOpen ? '全部收起' : '全部展开'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => addAnalysisItem(group.key)}
                      className="oa-btn-subtle h-7 px-2.5 text-[11px]"
                    >
                      <Plus className="h-3 w-3" />
                      新增要素
                    </button>
                  </div>
                </div>

                {/* 分组内要素列表 */}
                <AnimatePresence initial={false}>
                  {isGroupOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden border-t border-[#EDF2F7]"
                    >
                      <div className="divide-y divide-[#EDF2F7]">
                        {group.items.map((item) => {
                          const isItemOpen = Boolean(openItemIds[item.id]);
                          const firstLine = item.guideQuestions.find((q) => q.trim()) || '';
                          return (
                            <div
                              key={item.id}
                              className={item.enabled ? 'bg-white' : 'bg-slate-50/50 opacity-75'}
                            >
                              {/* 要素折叠头 */}
                              <div
                                role="button"
                                tabIndex={0}
                                aria-expanded={isItemOpen}
                                onClick={() =>
                                  setOpenItemIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                                }
                                onKeyDown={(e) => {
                                  if (e.target !== e.currentTarget) return;
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setOpenItemIds((prev) => ({
                                      ...prev,
                                      [item.id]: !prev[item.id],
                                    }));
                                  }
                                }}
                                className="flex cursor-pointer items-center justify-between gap-3 px-5 py-3 transition-colors hover:bg-[#FAFBFD]"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <ChevronRight
                                    className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                                      isItemOpen ? 'rotate-90 text-[#2356D8]' : ''
                                    }`}
                                  />
                                  <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1D46B8]">
                                    {item.dimensionCode}
                                  </span>
                                  <span className="shrink-0 text-[12.5px] font-semibold text-slate-900">
                                    {item.factorName}
                                  </span>
                                  {item.isCenterCore && (
                                    <span className="shrink-0 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-[#3730A3]">
                                      中心项
                                    </span>
                                  )}
                                  {!isItemOpen && firstLine && (
                                    <span className="hidden truncate text-[11.5px] text-slate-400 sm:inline">
                                      {firstLine}
                                    </span>
                                  )}
                                </div>

                                <div
                                  className="flex shrink-0 items-center gap-2"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <span className="hidden text-[11px] tabular-nums text-slate-400 sm:inline">
                                    {item.guideQuestions.filter((q) => q.trim()).length} 条话术
                                  </span>
                                  <button
                                    type="button"
                                    aria-pressed={item.enabled}
                                    onClick={() =>
                                      updateAnalysisItem(item.id, { enabled: !item.enabled })
                                    }
                                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                                      item.enabled
                                        ? 'bg-emerald-50 text-[#0F8A5F]'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    {item.enabled && <Check className="h-3 w-3" />}
                                    {item.enabled ? '已启用' : '已停用'}
                                  </button>
                                  {!item.isCenterCore && (
                                    <button
                                      type="button"
                                      aria-label={`删除要素 ${item.factorName}`}
                                      onClick={() => removeAnalysisItem(item.id)}
                                      className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                                      title="删除要素"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* 要素编辑展开区 */}
                              <AnimatePresence initial={false}>
                                {isItemOpen && (
                                  <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                                    className="overflow-hidden"
                                  >
                                    <div className="space-y-3 border-t border-[#F1F5F9] bg-[#FAFBFD]/70 px-3.5 py-3.5 sm:py-4 sm:pl-10 sm:pr-5">
                                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                                        <div>
                                          <label className="mb-1 block text-[11px] text-slate-500">
                                            维度代号
                                          </label>
                                          <input
                                            value={item.dimensionCode}
                                            onChange={(e) =>
                                              updateAnalysisItem(item.id, {
                                                dimensionCode: e.target.value,
                                              })
                                            }
                                            className="oa-input h-8 py-1 font-mono text-xs"
                                          />
                                        </div>
                                        <div>
                                          <label className="mb-1 block text-[11px] text-slate-500">
                                            维度名称
                                          </label>
                                          <input
                                            value={item.dimensionLabel}
                                            onChange={(e) =>
                                              updateAnalysisItem(item.id, {
                                                dimensionLabel: e.target.value,
                                              })
                                            }
                                            className="oa-input h-8 py-1 text-xs"
                                          />
                                        </div>
                                        <div>
                                          <label className="mb-1 block text-[11px] text-slate-500">
                                            要素名称
                                          </label>
                                          <input
                                            value={item.factorName}
                                            onChange={(e) =>
                                              updateAnalysisItem(item.id, {
                                                factorName: e.target.value,
                                              })
                                            }
                                            className="oa-input h-8 py-1 text-xs font-semibold"
                                          />
                                        </div>
                                        <div>
                                          <label className="mb-1 block text-[11px] text-slate-500">
                                            简短名称
                                          </label>
                                          <input
                                            value={item.ringLabel}
                                            onChange={(e) =>
                                              updateAnalysisItem(item.id, {
                                                ringLabel: e.target.value,
                                              })
                                            }
                                            className="oa-input h-8 py-1 text-xs"
                                          />
                                        </div>
                                      </div>

                                      <div>
                                        <label className="mb-1 block text-[11px] text-slate-500">
                                          引导话术（每行一条）
                                        </label>
                                        <AutoResizeTextarea
                                          minRows={Math.max(3, item.guideQuestions.length)}
                                          value={item.guideQuestions.join('\n')}
                                          onChange={(e) =>
                                            updateAnalysisItem(item.id, {
                                              guideQuestions: e.target.value.split('\n'),
                                            })
                                          }
                                        />
                                      </div>

                                      <div>
                                        <label className="mb-1 block text-[11px] text-slate-500">
                                          输入框提示文案
                                        </label>
                                        <input
                                          value={item.placeholder}
                                          onChange={(e) =>
                                            updateAnalysisItem(item.id, {
                                              placeholder: e.target.value,
                                            })
                                          }
                                          className="oa-input h-8 py-1 text-xs"
                                        />
                                      </div>
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </section>
      )}

      {/* Tab 4：诊断提示与选项（彻底去套盒：单层白卡 + 细分割线分组列表） */}
      {tab === 'options' && (
        <div className="space-y-4">
          {/* 单层白卡 1：项目诊断提示语 + 客户分层名称 */}
          <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex items-center gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC] px-5 py-3">
              <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
              <h3 className="text-[13px] font-semibold text-slate-900">项目诊断提示语与客户分层</h3>
            </div>

            <div className="divide-y divide-[#EDF2F7]">
              <div className="grid grid-cols-1 gap-3.5 p-5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-600">项目背景提示</label>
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
                  <label className="mb-1 block font-medium text-slate-600">项目风险提示</label>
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
                  <label className="mb-1 block font-medium text-slate-600">赢单策略提示</label>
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
                  <label className="mb-1 block font-medium text-slate-600">下一步计划提示</label>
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

              <div className="p-5">
                <div className="mb-3 text-[12px] font-semibold text-slate-700">客户分层名称</div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(['明星客户', '金牛客户', '潜力客户', '常规客户'] as const).map((tierKey) => (
                    <div key={tierKey}>
                      <label className="mb-1 block text-[11px] text-slate-500">{tierKey}</label>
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
              </div>
            </div>
          </section>

          {/* 单层白卡 2：自定义业务选项字典（细分割线分组列表，彻底消除多层套盒） */}
          <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-5 py-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#0F8A5F]" />
                <h3 className="text-[13px] font-semibold text-slate-900">自定义业务选项字典</h3>
              </div>
              <span className="text-[11px] tabular-nums text-slate-400">
                {optionDictGroups.length} 组
              </span>
            </div>

            <div className="divide-y divide-[#EDF2F7]">
              {optionDictGroups.map(({ key, label }) => (
                <div
                  key={key}
                  className="flex flex-col gap-2.5 px-5 py-4 md:flex-row md:items-start md:gap-6"
                >
                  <div className="flex shrink-0 items-center justify-between md:w-36 md:flex-col md:items-start md:gap-0.5 md:pt-1">
                    <span className="text-[12.5px] font-semibold text-slate-800">{label}</span>
                    <span className="text-[11px] tabular-nums text-slate-400">
                      {draft.options[key].length} 项
                    </span>
                  </div>

                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {draft.options[key].map((tag) => {
                        const isHighRisk =
                          key === 'riskTypes' && (HIGH_RISK_TYPES as readonly string[]).includes(tag);
                        const isSprintRisk =
                          key === 'riskTypes' && (SPRINT_RISK_TYPES as readonly string[]).includes(tag);
                        return (
                          <span
                            key={tag}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-medium ${
                              isHighRisk
                                ? 'bg-rose-50 text-[#DC2626]'
                                : isSprintRisk
                                ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                : 'bg-[#F1F5F9] text-slate-700'
                            }`}
                          >
                            <span>{tag}</span>
                            {isHighRisk && (
                              <span className="text-[10px] font-semibold opacity-75">高风险</span>
                            )}
                            {isSprintRisk && (
                              <span className="text-[10px] font-semibold opacity-75">冲刺</span>
                            )}
                            <button
                              type="button"
                              onClick={() => removeOptionTag(key, tag)}
                              aria-label={`移除 ${tag}`}
                              className="ml-0.5 rounded text-slate-400 transition hover:text-[#DC2626]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex max-w-sm items-center gap-1.5">
                      <input
                        aria-label={`添加${label}`}
                        value={newOptionInputs[key] || ''}
                        onChange={(e) =>
                          setNewOptionInputs((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                            e.preventDefault();
                            addOptionTag(key);
                          }
                        }}
                        placeholder={`添加${label}...`}
                        className="oa-input h-8 flex-1 py-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!newOptionInputs[key]?.trim()}
                        onClick={() => addOptionTag(key)}
                        className="oa-btn-subtle h-8 shrink-0 px-3 text-xs"
                      >
                        添加
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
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
  initialAnalysisSection?: AnalysisSectionKey;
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
      bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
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
