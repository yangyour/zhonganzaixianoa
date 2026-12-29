import { API_MODE } from '@/services/http';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  FileSignature,
  FormInput,
  Hash,
  Network,
  Percent,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Target,
  Trash2,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { IS_DMP } from '@/config/productLine';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  FilterToolbar,
  PageShell,
  SurfaceCard,
  type TabOption,
} from '@/components/ui/StripeKit';
import { MarginPricingRulesTab } from '@/components/admin/rules/MarginPricingRulesTab';
import { NumberingRulesTab } from '@/components/admin/rules/NumberingRulesTab';
import { ContractCommerceRulesTab } from '@/components/admin/rules/ContractCommerceRulesTab';
import { VendorMatrixRulesTab } from '@/components/admin/rules/VendorMatrixRulesTab';
import { DeliverySlaRulesTab } from '@/components/admin/rules/DeliverySlaRulesTab';
import { WorkCalendarRulesTab } from '@/components/admin/rules/WorkCalendarRulesTab';
import { ChannelEvalRulesTab } from '@/components/admin/rules/ChannelEvalRulesTab';
import { SalesRenewalRulesTab } from '@/components/admin/rules/SalesRenewalRulesTab';
import { TargetAndKpiRulesTab } from '@/components/admin/rules/TargetAndKpiRulesTab';
import { CustomFieldsRulesTab } from '@/components/admin/rules/CustomFieldsRulesTab';
import {
  DEFAULT_LEGAL_REDLINE_RULE_SET,
  getLegalRedlineRules,
  saveLegalRedlineRules,
  type LegalRedlineRuleItem,
  type LegalRedlineRuleSet,
  type LegalRedlineSeverity,
} from '@/services/api/businessRules.api';
import { useOAStore } from '@/store/OAStoreContext';

type RuleTabKey =
  | 'pricing'
  | 'sales_renewal'
  | 'channel_eval'
  | 'commerce'
  | 'legal_redlines'
  | 'delivery'
  | 'target_kpi'
  | 'custom_fields'
  | 'numbering'
  | 'vendors'
  | 'calendar';

const RULE_TABS: TabOption[] = [
  { value: 'pricing', label: '毛利与报价', icon: <Percent className="h-3.5 w-3.5" /> },
  { value: 'sales_renewal', label: IS_DMP ? '商机与续费借测' : '商机与续费', icon: <TrendingUp className="h-3.5 w-3.5" /> },
  ...(IS_DMP
    ? [{ value: 'channel_eval', label: '渠道与评估', icon: <Network className="h-3.5 w-3.5" /> }]
    : []),
  { value: 'commerce', label: '合同与财务', icon: <FileSignature className="h-3.5 w-3.5" /> },
  { value: 'legal_redlines', label: '非标红线', icon: <Scale className="h-3.5 w-3.5" /> },
  { value: 'delivery', label: '交付与 SLA', icon: <Wrench className="h-3.5 w-3.5" /> },
  { value: 'target_kpi', label: '目标与 KPI', icon: <Target className="h-3.5 w-3.5" /> },
  { value: 'custom_fields', label: '自定义字段', icon: <FormInput className="h-3.5 w-3.5" /> },
  { value: 'numbering', label: '单号规则', icon: <Hash className="h-3.5 w-3.5" /> },
  { value: 'vendors', label: '原厂矩阵', icon: <Building2 className="h-3.5 w-3.5" /> },
  { value: 'calendar', label: '日历与人资', icon: <CalendarClock className="h-3.5 w-3.5" /> },
];

const sevBadge = (s: LegalRedlineSeverity) => (s === 'high' ? '高危' : s === 'medium' ? '中风险' : '低关注');

const LegalRedlinesRulesSection: React.FC<{
  onDraftState: (dirty: boolean, saving: boolean) => void;
}> = ({ onDraftState }) => {
  const { pushToast } = useOAStore();
  const [ruleSet, setRuleSet] = useState<LegalRedlineRuleSet>(DEFAULT_LEGAL_REDLINE_RULE_SET);
  const [savedSnapshot, setSavedSnapshot] = useState<LegalRedlineRuleSet>(
    DEFAULT_LEGAL_REDLINE_RULE_SET
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [keywordEdit, setKeywordEdit] = useState<{ code: string; text: string } | null>(null);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getLegalRedlineRules();
      setLoadFailed(false);
      setRuleSet(data);
      setSavedSnapshot(data);
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载法务红线规则失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const isDirty = useMemo(
    () => JSON.stringify(ruleSet) !== JSON.stringify(savedSnapshot),
    [ruleSet, savedSnapshot]
  );

  useEffect(() => { onDraftState(isDirty, saving); }, [isDirty, saving, onDraftState]);

  const updateRule = (idx: number, patch: Partial<LegalRedlineRuleItem>) => {
    setRuleSet((prev) => ({
      ...prev,
      rules: prev.rules.map((it, i) => (i === idx ? { ...it, ...patch } : it)),
    }));
  };

  const handleAddRule = () => {
    setRuleSet((prev) => ({
      ...prev,
      rules: [
        ...prev.rules,
        {
          code: `CUSTOM_${Date.now()}`,
          name: '新增自定义红线',
          severity: 'medium',
          enabled: true,
          keywords: ['无条件赔偿'],
          suggestion: '建议协商明确责任上限与履约前提条件。',
        },
      ],
    }));
  };

  const handleSave = async () => {
    if (saving || !isDirty) return;
    setSaving(true);
    try {
      const saved = await saveLegalRedlineRules(ruleSet);
      setRuleSet(saved);
      setSavedSnapshot(saved);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
      pushToast('非标合同红线规则已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存法务红线规则失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loadFailed && !loading) {
    return (
      <div role="alert" className="flex flex-col items-center gap-4 py-14 text-sm text-slate-600">
        非标合同规则加载失败
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => void loadRules()}>重新加载</button>
      </div>
    );
  }
  if (loading) {
    return (
      <div className="space-y-4 px-3 pb-6 pt-3 sm:px-4 sm:pt-4 lg:px-6" aria-busy="true">
        <SurfaceCard>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <span key={i} className="oa-skeleton h-11 rounded-lg" />
            ))}
          </div>
        </SurfaceCard>
        <SurfaceCard>
          <div className="space-y-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="space-y-2 border-b border-[#EDF2F7] pb-4 last:border-b-0 last:pb-0">
                <span className="oa-skeleton block h-6 w-56 rounded-lg" />
                <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                  <span className="oa-skeleton block h-8 w-full rounded-lg" />
                  <span className="oa-skeleton block h-8 w-full rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </SurfaceCard>
      </div>
    );
  }

  return (
    <div className="space-y-4 px-3 pb-6 pt-3 sm:px-4 sm:pt-4 lg:px-6">
      <SurfaceCard
        title="非标合同审阅基准"
        icon={<Scale className="h-3.5 w-3.5" />}
        badge={isDirty ? '未保存' : '已生效'}
        badgeTone={isDirty ? 'amber' : 'emerald'}
        extra={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRuleSet(DEFAULT_LEGAL_REDLINE_RULE_SET)}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              恢复默认
            </button>
            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={() => void handleSave()}
              className={`h-8 px-3.5 text-xs active:scale-[0.98] ${
                savedFlash
                  ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                  : 'oa-btn-brand disabled:opacity-50'
              }`}
            >
              {savedFlash ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  已保存
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5" />
                  {saving ? '保存中...' : '保存规则'}
                </>
              )}
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <div className="flex flex-col justify-between space-y-1.5">
            <span className="text-xs font-medium text-slate-600">双章归档前强制风险审阅</span>
            <div className="flex h-9 items-center justify-between border-b border-[#EDF2F7] pb-1">
              <span className="text-xs font-semibold text-slate-800">
                {ruleSet.requireReviewBeforeCustomSeal ? '须先审阅确认' : '允许后补审阅'}
              </span>
              <SpringSwitch
                checked={ruleSet.requireReviewBeforeCustomSeal}
                onChange={(checked) =>
                  setRuleSet((prev) => ({ ...prev, requireReviewBeforeCustomSeal: checked }))
                }
                ariaLabel="双章归档前强制风险审阅"
              />
            </div>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-600">违约金封顶参考上限</span>
            <div className="relative">
              <input
                type="number"
                min={1}
                max={100}
                value={ruleSet.maxLiabilityCapPct}
                onChange={(e) =>
                  setRuleSet((prev) => ({
                    ...prev,
                    maxLiabilityCapPct: Math.max(1, Math.min(100, Number(e.target.value) || 20)),
                  }))
                }
                className="oa-input h-9 py-0 pr-8 text-sm font-semibold tabular-nums"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                %
              </span>
            </div>
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-600">默示验收参考期限</span>
            <div className="relative">
              <input
                type="number"
                min={1}
                max={90}
                value={ruleSet.defaultSilentAcceptDays}
                onChange={(e) =>
                  setRuleSet((prev) => ({
                    ...prev,
                    defaultSilentAcceptDays: Math.max(1, Math.min(90, Number(e.target.value) || 15)),
                  }))
                }
                className="oa-input h-9 py-0 pr-14 text-sm font-semibold tabular-nums"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                工作日
              </span>
            </div>
          </label>
        </div>
      </SurfaceCard>

      <SurfaceCard
        title="红线条款规则库"
        badge={`${ruleSet.rules.filter((r) => r.enabled !== false).length} / ${ruleSet.rules.length} 启用`}
        badgeTone="brand"
        extra={API_MODE !== 'remote' &&
          <button
            type="button"
            onClick={handleAddRule}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新增红线条款
          </button>
        }
      >
        <div className="divide-y divide-[#EDF2F7]">
          {ruleSet.rules.map((rule, idx) => (
            <div
              key={rule.code}
              className={`space-y-2.5 py-3.5 transition-opacity first:pt-0 last:pb-0 ${
                rule.enabled === false ? 'opacity-60' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#DCE4F0] bg-[#F8FAFC] font-mono text-[10.5px] font-bold tabular-nums text-slate-500">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <SpringSwitch
                    checked={rule.enabled !== false}
                    onChange={(enabled) => updateRule(idx, { enabled })}
                    ariaLabel={`启用红线 ${rule.name}`}
                  />
                  <input
                    type="text"
                    aria-label={`第 ${idx + 1} 条红线名称`} value={rule.name}
                    onChange={(e) => updateRule(idx, { name: e.target.value })}
                    className="oa-input h-8 min-w-[180px] flex-1 max-w-xs py-1 text-xs font-semibold"
                  />
                  <select
                    aria-label={`${rule.name}风险等级`} value={rule.severity}
                    onChange={(e) =>
                      updateRule(idx, { severity: e.target.value as LegalRedlineSeverity })
                    }
                    className="oa-input h-8 w-auto py-1 text-xs"
                  >
                    <option value="high">高危</option>
                    <option value="medium">中风险</option>
                    <option value="low">低关注</option>
                  </select>
                  <StatusBadge value={sevBadge(rule.severity)} />
                </div>
                {API_MODE !== 'remote' && (
                  <button
                    type="button"
                    disabled={ruleSet.rules.length <= 1}
                    onClick={() =>
                      setRuleSet((prev) => ({
                        ...prev,
                        rules: prev.rules.filter((_, i) => i !== idx),
                      }))
                    }
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35"
                    aria-label="删除红线条款"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                <label className="space-y-1">
                  <span className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                    <span>触发关键词（逗号分隔）</span>
                    <span className="tabular-nums text-slate-400">{rule.keywords.length} 词</span>
                  </span>
                  <input
                    type="text"
                    value={keywordEdit?.code === rule.code ? keywordEdit.text : rule.keywords.join('，')}
                      onBlur={() => setKeywordEdit(null)}
                      onChange={(e) => {
                        const text = e.target.value;
                        setKeywordEdit({ code: rule.code, text });
                        updateRule(idx, {
                          keywords: text.split(/[,，、]/).map((s) => s.trim()).filter(Boolean),
                        });
                      }}
                      className="oa-input h-8 py-1 text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] font-medium text-slate-500">商务谈判修改建议</span>
                  <input
                    type="text"
                    value={rule.suggestion}
                    onChange={(e) => updateRule(idx, { suggestion: e.target.value })}
                    className="oa-input h-8 py-1 text-xs"
                  />
                </label>
              </div>
            </div>
          ))}
        </div>
      </SurfaceCard>
    </div>
  );
};

export const BusinessRulesCenterPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const validTabSet = useMemo(() => new Set(RULE_TABS.map((t) => t.value)), []);
  const urlTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<RuleTabKey>(
    urlTab && validTabSet.has(urlTab) ? (urlTab as RuleTabKey) : 'pricing'
  );
  const railRef = useRef<HTMLDivElement | null>(null);
  const [pendingTab, setPendingTab] = useState<RuleTabKey | null>(null);
  const [editing, setEditing] = useState({ dirty: false, saving: false });
  const onDraftState = useCallback((dirty: boolean, saving: boolean) => {
    setEditing({ dirty, saving });
  }, []);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const syncRailOverflow = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    syncRailOverflow();
    const ro = new ResizeObserver(syncRailOverflow);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncRailOverflow]);

  useEffect(() => {
    if (urlTab && validTabSet.has(urlTab) && urlTab !== activeTab) {
      setEditing({ dirty: false, saving: false });
      setActiveTab(urlTab as RuleTabKey);
    }
  }, [urlTab, validTabSet, activeTab]);

  const changeTab = (next: RuleTabKey) => {
    setPendingTab(null);
    setEditing({ dirty: false, saving: false });
    setActiveTab(next);
    setSearchParams({ tab: next }, { replace: true });
    const container = railRef.current;
    const activeBtn = container?.querySelector<HTMLElement>(`[data-rule-tab="${next}"]`);
    activeBtn?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  };

  const handleTabChange = (val: string) => {
    if (val === activeTab || editing.saving) return;
    if (editing.dirty) setPendingTab(val as RuleTabKey);
    else changeTab(val as RuleTabKey);
  };

  const nudgeRail = (dir: -1 | 1) => {
    railRef.current?.scrollBy({ left: dir * 240, behavior: 'smooth' });
  };

  return (
    <PageShell>
      <FilterToolbar className="sticky top-0 z-20 !py-2">
        <div className="relative flex w-full min-w-0 items-center">
          {canScrollLeft && (
            <div className="pointer-events-none absolute inset-y-0 left-0 z-20 flex items-center bg-gradient-to-r from-white via-white/95 to-transparent pr-5">
              <button
                type="button"
                onClick={() => nudgeRail(-1)}
                aria-label="向左滚动标签"
                className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border border-[#D8E1EE] bg-white text-slate-500 shadow-[0_1px_3px_rgba(15,23,42,0.08)] transition hover:border-[#B6C8E2] hover:text-[#2356D8] active:scale-95"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div
            ref={railRef}
            onScroll={syncRailOverflow}
            className="no-scrollbar flex w-full min-w-0 scroll-px-10 items-center overflow-x-auto motion-safe:scroll-smooth"
          >
            <div
              role="tablist"
              aria-label="业务规则"
              className="ax-segmented inline-flex shrink-0 flex-nowrap items-center gap-0.5"
              onKeyDown={(event) => {
                const buttons = Array.from(event.currentTarget.querySelectorAll('button'));
                const index = buttons.indexOf(event.target as HTMLButtonElement);
                if (index < 0) return;
                const positions: Record<string, number> = {
                  ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: buttons.length - 1,
                };
                const next = positions[event.key];
                if (next === undefined) return;
                event.preventDefault();
                buttons[(next + buttons.length) % buttons.length].focus();
              }}
            >
              {RULE_TABS.map((opt) => {
                const active = activeTab === opt.value;
                return (
                  <button
                    key={opt.value}
                    role="tab"
                    id={`rule-tab-${opt.value}`}
                    aria-controls="business-rule-panel"
                    aria-selected={active}
                    disabled={!active && editing.saving}
                    tabIndex={active ? 0 : -1}
                    data-rule-tab={opt.value}
                    type="button"
                    onClick={() => handleTabChange(opt.value)}
                    className={`relative shrink-0 whitespace-nowrap rounded-[7px] px-3 py-1.5 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/45 md:py-[5px] ${
                      active
                        ? 'font-semibold text-slate-900'
                        : 'font-medium text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="business-rules-center-tabs"
                        transition={{ type: 'spring', stiffness: 540, damping: 38 }}
                        className="absolute inset-0 rounded-[7px] border border-[#D4DFEE] bg-gradient-to-b from-white to-[#FAFBFD] shadow-[0_1px_3px_rgba(15,23,42,0.09),inset_0_1px_0_#FFFFFF,inset_0_-1.5px_0_rgba(15,23,42,0.06)]"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {opt.icon && (
                        <span className={active ? 'text-[#2356D8]' : 'text-slate-400'}>
                          {opt.icon}
                        </span>
                      )}
                      <span>{opt.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {canScrollRight && (
            <div className="pointer-events-none absolute inset-y-0 right-0 z-20 flex items-center bg-gradient-to-l from-white via-white/95 to-transparent pl-5">
              <button
                type="button"
                onClick={() => nudgeRail(1)}
                aria-label="向右滚动标签"
                className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border border-[#D8E1EE] bg-white text-slate-500 shadow-[0_1px_3px_rgba(15,23,42,0.08)] transition hover:border-[#B6C8E2] hover:text-[#2356D8] active:scale-95"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </FilterToolbar>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeTab}
          id="business-rule-panel"
          role="tabpanel"
          aria-labelledby={`rule-tab-${activeTab}`}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {activeTab === 'pricing' && <MarginPricingRulesTab onDraftState={onDraftState} />}
          {activeTab === 'sales_renewal' && <SalesRenewalRulesTab onDraftState={onDraftState} />}
          {activeTab === 'channel_eval' && IS_DMP && <ChannelEvalRulesTab onDraftState={onDraftState} />}
          {activeTab === 'numbering' && <NumberingRulesTab />}
          {activeTab === 'commerce' && <ContractCommerceRulesTab onDraftState={onDraftState} />}
          {activeTab === 'legal_redlines' && <LegalRedlinesRulesSection onDraftState={onDraftState} />}
          {activeTab === 'vendors' && <VendorMatrixRulesTab />}
          {activeTab === 'delivery' && <DeliverySlaRulesTab onDraftState={onDraftState} />}
          {activeTab === 'target_kpi' && <TargetAndKpiRulesTab />}
          {activeTab === 'custom_fields' && <CustomFieldsRulesTab onDraftState={onDraftState} />}
          {activeTab === 'calendar' && <WorkCalendarRulesTab onDraftState={onDraftState} />}
        </motion.div>
      </AnimatePresence>
      <Modal
        open={Boolean(pendingTab)}
        title="放弃未保存的规则？"
        tone="amber"
        maxWidthClass="max-w-md"
        onClose={() => setPendingTab(null)}
        footer={
          <>
            <button type="button" autoFocus className="oa-btn-ghost text-xs" onClick={() => setPendingTab(null)}>继续编辑</button>
            <button type="button" className="oa-btn-destroy text-xs" onClick={() => pendingTab && changeTab(pendingTab)}>放弃并切换</button>
          </>
        }
      >
        <p className="text-[13px] text-slate-700">切换到「{RULE_TABS.find((item) => item.value === pendingTab)?.label}」将丢失本页未保存的修改。</p>
      </Modal>
    </PageShell>
  );
};
