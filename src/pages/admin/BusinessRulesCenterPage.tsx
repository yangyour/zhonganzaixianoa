import { API_MODE } from '@/services/http';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2,
  CalendarClock,
  FileSignature,
  Hash,
  Percent,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Trash2,
  Wrench,
} from 'lucide-react';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  FilterToolbar,
  PageShell,
  SegmentedTabs,
  SurfaceCard,
  type TabOption,
} from '@/components/ui/StripeKit';
import { MarginPricingRulesTab } from '@/components/admin/rules/MarginPricingRulesTab';
import { NumberingRulesTab } from '@/components/admin/rules/NumberingRulesTab';
import { ContractCommerceRulesTab } from '@/components/admin/rules/ContractCommerceRulesTab';
import { VendorMatrixRulesTab } from '@/components/admin/rules/VendorMatrixRulesTab';
import { DeliverySlaRulesTab } from '@/components/admin/rules/DeliverySlaRulesTab';
import { WorkCalendarRulesTab } from '@/components/admin/rules/WorkCalendarRulesTab';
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
  | 'numbering'
  | 'commerce'
  | 'legal_redlines'
  | 'vendors'
  | 'delivery'
  | 'calendar';

const RULE_TABS: TabOption[] = [
  { value: 'pricing', label: '毛利与报价', icon: <Percent className="h-3.5 w-3.5" /> },
  { value: 'numbering', label: '单号规则', icon: <Hash className="h-3.5 w-3.5" /> },
  { value: 'commerce', label: '合同与财务', icon: <FileSignature className="h-3.5 w-3.5" /> },
  { value: 'legal_redlines', label: '非标合同红线', icon: <Scale className="h-3.5 w-3.5" /> },
  { value: 'vendors', label: '原厂矩阵', icon: <Building2 className="h-3.5 w-3.5" /> },
  { value: 'delivery', label: '交付与 SLA', icon: <Wrench className="h-3.5 w-3.5" /> },
  { value: 'calendar', label: '日历与人资', icon: <CalendarClock className="h-3.5 w-3.5" /> },
];

const sevBadge = (s: LegalRedlineSeverity) => (s === 'high' ? '高危' : s === 'medium' ? '中风险' : '待处理');

const LegalRedlinesRulesSection: React.FC = () => {
  const { pushToast } = useOAStore();
  const [ruleSet, setRuleSet] = useState<LegalRedlineRuleSet>(DEFAULT_LEGAL_REDLINE_RULE_SET);
  const [savedSnapshot, setSavedSnapshot] = useState<LegalRedlineRuleSet>(
    DEFAULT_LEGAL_REDLINE_RULE_SET
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getLegalRedlineRules();
      setRuleSet(data);
      setSavedSnapshot(data);
    } catch (err) {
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
    setSaving(true);
    try {
      const saved = await saveLegalRedlineRules(ruleSet);
      setRuleSet(saved);
      setSavedSnapshot(saved);
      pushToast('非标合同红线规则已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存法务红线规则失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="px-3 sm:px-4 lg:px-6">
        <SurfaceCard>
          <div className="py-10 text-center text-xs text-slate-400">正在加载红线规则...</div>
        </SurfaceCard>
      </div>
    );
  }

  return (
    <div className="space-y-4 px-3 pb-6 sm:px-4 lg:px-6">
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
              className="oa-btn-brand h-8 px-3.5 text-xs"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存中...' : '保存规则'}
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5">
            <span className="text-xs font-medium text-slate-700">双章归档前须先完成审阅确认</span>
            <SpringSwitch
              checked={ruleSet.requireReviewBeforeCustomSeal}
              onChange={(checked) =>
                setRuleSet((prev) => ({ ...prev, requireReviewBeforeCustomSeal: checked }))
              }
              ariaLabel="双章归档前强制风险审阅"
            />
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
            <span className="font-medium text-slate-700">违约金封顶参考上限</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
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
                className="h-7 w-16 rounded-md border border-[#D2DCE9] bg-white px-2 text-right font-semibold text-slate-900 outline-none focus:border-[#2356D8]"
              />
              <span className="text-slate-500">%</span>
            </span>
          </label>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
            <span className="font-medium text-slate-700">默示验收参考期限</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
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
                className="h-7 w-16 rounded-md border border-[#D2DCE9] bg-white px-2 text-right font-semibold text-slate-900 outline-none focus:border-[#2356D8]"
              />
              <span className="text-slate-500">工作日</span>
            </span>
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
            <div key={rule.code} className="space-y-2.5 py-3.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <SpringSwitch
                    checked={rule.enabled !== false}
                    onChange={(enabled) => updateRule(idx, { enabled })}
                    ariaLabel={`启用红线 ${rule.name}`}
                  />
                  <input
                    type="text"
                    value={rule.name}
                    onChange={(e) => updateRule(idx, { name: e.target.value })}
                    className="h-8 min-w-[180px] flex-1 max-w-xs rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs font-semibold text-slate-900 outline-none focus:border-[#2356D8]"
                  />
                  <select
                    value={rule.severity}
                    onChange={(e) =>
                      updateRule(idx, { severity: e.target.value as LegalRedlineSeverity })
                    }
                    className="h-8 rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-[#2356D8]"
                  >
                    <option value="high">高危</option>
                    <option value="medium">中风险</option>
                    <option value="low">低关注</option>
                  </select>
                  <StatusBadge value={sevBadge(rule.severity)} />
                </div>
                {API_MODE !== 'remote' && <button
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
                </button>}
              </div>

              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-500">触发关键词（逗号分隔）</span>
                  <input
                    type="text"
                    value={rule.keywords.join('，')}
                    onChange={(e) =>
                      updateRule(idx, {
                        keywords: e.target.value
                          .split(/[,，、]/)
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="h-8 w-full rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-[#2356D8]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-slate-500">商务谈判修改建议</span>
                  <input
                    type="text"
                    value={rule.suggestion}
                    onChange={(e) => updateRule(idx, { suggestion: e.target.value })}
                    className="h-8 w-full rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-[#2356D8]"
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
  const [activeTab, setActiveTab] = useState<RuleTabKey>('pricing');

  return (
    <PageShell>
      <FilterToolbar className="sticky top-0 z-20">
        <div className="relative flex w-full min-w-0 items-center justify-between gap-2">
          <SegmentedTabs
            options={RULE_TABS}
            value={activeTab}
            onChange={(val) => setActiveTab(val as RuleTabKey)}
            layoutId="business-rules-center-tabs"
            className="!flex-nowrap overflow-x-auto"
          />
        </div>
      </FilterToolbar>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeTab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {activeTab === 'pricing' && <MarginPricingRulesTab />}
          {activeTab === 'numbering' && <NumberingRulesTab />}
          {activeTab === 'commerce' && <ContractCommerceRulesTab />}
          {activeTab === 'legal_redlines' && <LegalRedlinesRulesSection />}
          {activeTab === 'vendors' && <VendorMatrixRulesTab />}
          {activeTab === 'delivery' && <DeliverySlaRulesTab />}
          {activeTab === 'calendar' && <WorkCalendarRulesTab />}
        </motion.div>
      </AnimatePresence>
    </PageShell>
  );
};
