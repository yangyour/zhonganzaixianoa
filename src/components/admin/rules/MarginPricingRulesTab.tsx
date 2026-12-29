import { API_MODE } from '@/services/http';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Popconfirm } from 'antd';
import {
  Check,
  Clock,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  ActionPill,
  DataTableCard,
  EmptyState,
  FilterPillGroup,
  MetricBand,
  MetricTile,
  SearchPillInput,
  SurfaceCard,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import {
  DEFAULT_LABOR_COST_RATES,
  DEFAULT_PRICING_RULE_SET,
  createMarginRedline,
  deleteMarginRedline,
  getLaborCostRates,
  getRuleSet,
  listMarginRedlines,
  listPublicVendors,
  saveLaborCostRates,
  saveRuleSet,
  updateMarginRedline,
  type LaborCostRateItem,
  type MarginRedlineItem,
  type PricingRuleSet,
  type UpsertMarginRedlinePayload,
  type VendorMasterItem,
} from '@/services/api/businessRules.api';
import { useOAStore } from '@/store/OAStoreContext';

const COMMON_PRODUCT_LINES = [
  '下一代防火墙',
  '超融合一体机',
  '数通交换机',
  '终端数据防泄密',
  'WAF 与态势感知',
  '安全维保服务',
  '云安全订阅',
];

interface TagEditorRowProps {
  label: string;
  items: string[];
  placeholder: string;
  onAdd: (val: string) => void;
  onRemove: (val: string) => void;
  numeric?: boolean;
  suffix?: string;
}

const TagEditorRow: React.FC<TagEditorRowProps> = ({
  label,
  items,
  placeholder,
  onAdd,
  onRemove,
  numeric = false,
  suffix = '',
}) => {
  const [draft, setDraft] = useState('');

  const handleCommit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (numeric) {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n < 0 || n > 100) return;
      onAdd(String(n));
    } else {
      onAdd(trimmed);
    }
    setDraft('');
  };

  return (
    <div className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-[136px_1fr] sm:items-start sm:gap-4">
      <div className="pt-1 text-xs font-medium text-slate-600">{label}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((item) => (
          <span
            key={item}
            className="inline-flex items-center gap-1 rounded-md border border-[#DCE4F0] bg-[#F8FAFC] px-2 py-1 text-xs font-medium text-slate-700 tabular-nums"
          >
            <span>
              {item}
              {suffix}
            </span>
            <button
              type="button"
              onClick={() => onRemove(item)}
              className="rounded text-slate-400 transition hover:text-rose-600"
              aria-label={`移除 ${item}`}
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <div className="inline-flex items-center gap-1">
          <input
            type={numeric ? 'number' : 'text'}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                e.preventDefault();
                handleCommit();
              }
            }}
            placeholder={placeholder}
            className="h-7 w-32 rounded-md border border-dashed border-[#CBD5E1] bg-white px-2 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
          />
          <button
            type="button"
            onClick={handleCommit}
            className="inline-flex h-7 items-center gap-0.5 rounded-md border border-[#D8E1EE] bg-white px-2 text-xs font-medium text-slate-600 transition hover:border-[#2356D8] hover:text-[#2356D8]"
          >
            <Plus className="h-3 w-3" />
            添加
          </button>
        </div>
      </div>
    </div>
  );
};

export const MarginPricingRulesTab: React.FC<{
  onDraftState?: (dirty: boolean, saving: boolean) => void;
}> = ({ onDraftState }) => {
  const { pushToast } = useOAStore();

  const [pricingRule, setPricingRule] = useState<PricingRuleSet>(DEFAULT_PRICING_RULE_SET);
  const [savedPricingSnapshot, setSavedPricingSnapshot] =
    useState<PricingRuleSet>(DEFAULT_PRICING_RULE_SET);
  const [savingRule, setSavingRule] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const [redlines, setRedlines] = useState<MarginRedlineItem[]>([]);
  const [vendors, setVendors] = useState<VendorMasterItem[]>([]);
  const [laborRates, setLaborRates] = useState<LaborCostRateItem[]>(DEFAULT_LABOR_COST_RATES);
  const [savedLaborSnapshot, setSavedLaborSnapshot] = useState<LaborCostRateItem[]>(
    DEFAULT_LABOR_COST_RATES
  );
  const [savingLabor, setSavingLabor] = useState(false);
  const [loading, setLoading] = useState(true);

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all');

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MarginRedlineItem | null>(null);
  const [formState, setFormState] = useState<UpsertMarginRedlinePayload>({
    productLine: '',
    vendorBrand: '',
    minMarginPct: 18,
    enabled: true,
    remark: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ruleData, redlineList, vendorList, laborList] = await Promise.all([
        getRuleSet<PricingRuleSet>('pricing', DEFAULT_PRICING_RULE_SET),
        listMarginRedlines(),
        listPublicVendors(),
        getLaborCostRates(),
      ]);
      setPricingRule(ruleData);
      setSavedPricingSnapshot(ruleData);
      setRedlines(redlineList);
      setVendors(vendorList);
      setLaborRates(laborList);
      setSavedLaborSnapshot(laborList);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '加载报价规则失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const isPricingDirty = useMemo(
    () => JSON.stringify(pricingRule) !== JSON.stringify(savedPricingSnapshot),
    [pricingRule, savedPricingSnapshot]
  );

  const isLaborDirty = useMemo(
    () => JSON.stringify(laborRates) !== JSON.stringify(savedLaborSnapshot),
    [laborRates, savedLaborSnapshot]
  );

  React.useEffect(() => {
    onDraftState?.(isPricingDirty || isLaborDirty, savingRule || savingLabor);
  }, [onDraftState, isPricingDirty, isLaborDirty, savingRule, savingLabor]);

  const isSavedRate = (id: string) =>
    API_MODE === 'remote' && savedLaborSnapshot.some((rate) => rate.id === id);

  const handleSaveLaborRates = async () => {
    if (laborRates.length === 0) {
      pushToast('请至少保留一条岗位人天成本标准', 'warning');
      return;
    }
    setSavingLabor(true);
    try {
      const saved = await saveLaborCostRates(laborRates);
      setLaborRates(saved);
      setSavedLaborSnapshot(saved);
      pushToast('技术岗位人天标准成本表已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存人天成本表失败', 'error');
    } finally {
      setSavingLabor(false);
    }
  };

  const handleAddLaborRate = () => {
    setLaborRates((prev) => [
      ...prev,
      {
        id: `lcr-custom-${Date.now()}`,
        roleTrack: '交付序列',
        gradeLevel: '中级/骨干',
        dailyCostYuan: 1200,
        hourlyCostYuan: 150,
        remark: '',
      },
    ]);
  };

  const handleSavePricingRule = async () => {
    if (pricingRule.defaultMarginRedlinePct < 0 || pricingRule.defaultMarginRedlinePct > 100) {
      pushToast('默认毛利红线须在 0% - 100% 之间', 'warning');
      return;
    }
    if (
      pricingRule.specialDiscountThresholdPct <= 0 ||
      pricingRule.specialDiscountThresholdPct > 100
    ) {
      pushToast('特价折扣触发线须在 1% - 100% 之间', 'warning');
      return;
    }
    if (pricingRule.taxRateOptions.length === 0) {
      pushToast('请至少保留一项可选税率', 'warning');
      return;
    }
    setSavingRule(true);
    try {
      const saved = await saveRuleSet<PricingRuleSet>('pricing', pricingRule);
      setPricingRule(saved);
      setSavedPricingSnapshot(saved);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
      pushToast('报价规则已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存报价规则失败', 'error');
    } finally {
      setSavingRule(false);
    }
  };

  const filteredRedlines = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return redlines.filter((item) => {
      if (statusFilter === 'enabled' && !item.enabled) return false;
      if (statusFilter === 'disabled' && item.enabled) return false;
      if (!q) return true;
      return (
        (item.productLine || '全产品线').toLowerCase().includes(q) ||
        (item.vendorBrand || '全品牌').toLowerCase().includes(q) ||
        item.remark.toLowerCase().includes(q)
      );
    });
  }, [redlines, keyword, statusFilter]);

  const enabledRedlinesCount = useMemo(
    () => redlines.filter((r) => r.enabled).length,
    [redlines]
  );

  const openCreateDrawer = () => {
    setEditingItem(null);
    setFormState({
      productLine: '',
      vendorBrand: '',
      minMarginPct: pricingRule.defaultMarginRedlinePct,
      enabled: true,
      remark: '',
    });
    setDrawerOpen(true);
  };

  const openEditDrawer = (item: MarginRedlineItem) => {
    setEditingItem(item);
    setFormState({
      productLine: item.productLine,
      vendorBrand: item.vendorBrand,
      minMarginPct: item.minMarginPct,
      enabled: item.enabled,
      remark: item.remark,
    });
    setDrawerOpen(true);
  };

  const handleToggleRedline = async (item: MarginRedlineItem, enabled: boolean) => {
    setRedlines((prev) => prev.map((r) => (r.id === item.id ? { ...r, enabled } : r)));
    try {
      const updated = await updateMarginRedline(item.id, {
        productLine: item.productLine,
        vendorBrand: item.vendorBrand,
        minMarginPct: item.minMarginPct,
        enabled,
        remark: item.remark,
      });
      setRedlines((prev) => prev.map((r) => (r.id === item.id ? updated : r)));
      pushToast(enabled ? '已启用该红线规则' : '已停用该红线规则', 'success');
    } catch (err) {
      setRedlines((prev) => prev.map((r) => (r.id === item.id ? item : r)));
      pushToast(err instanceof Error ? err.message : '状态切换失败', 'error');
    }
  };

  const handleSubmitDrawer = async () => {
    if (submitting) return;
    if (
      !Number.isFinite(formState.minMarginPct) ||
      formState.minMarginPct < 0 ||
      formState.minMarginPct > 100
    ) {
      pushToast('最低毛利红线须在 0% - 100% 之间', 'warning');
      return;
    }
    const normProduct = formState.productLine.trim();
    const normBrand = formState.vendorBrand.trim();
    const duplicate = redlines.find(
      (r) =>
        r.id !== editingItem?.id &&
        r.productLine.trim() === normProduct &&
        r.vendorBrand.trim() === normBrand
    );
    if (duplicate) {
      pushToast('该「产品线 × 品牌」组合已存在红线规则', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const payload: UpsertMarginRedlinePayload = {
        productLine: normProduct,
        vendorBrand: normBrand,
        minMarginPct: Math.round(formState.minMarginPct * 100) / 100,
        enabled: formState.enabled,
        remark: formState.remark.trim(),
      };
      if (editingItem) {
        const updated = await updateMarginRedline(editingItem.id, payload);
        setRedlines((prev) => prev.map((r) => (r.id === editingItem.id ? updated : r)));
        pushToast('红线规则已更新', 'success');
      } else {
        const created = await createMarginRedline(payload);
        setRedlines((prev) => [...prev, created]);
        pushToast('已新增毛利红线规则', 'success');
      }
      setDrawerOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存红线失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRedline = async (item: MarginRedlineItem) => {
    try {
      await deleteMarginRedline(item.id);
      setRedlines((prev) => prev.filter((r) => r.id !== item.id));
      pushToast('已删除该红线规则', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  return (
    <div className="pb-6">
      <MetricBand cols={4}>
        <MetricTile
          label="默认毛利红线"
          value={`${pricingRule.defaultMarginRedlinePct}%`}
          tone="brand"
          icon={<Percent />}
          highlight
        />
        <MetricTile
          label="特价触发折扣线"
          value={`${pricingRule.specialDiscountThresholdPct}%`}
          tone="amber"
          icon={<Tag />}
          meta={pricingRule.requireVoucherForSpecial ? '必传原厂批文' : '批文选填'}
        />
        <MetricTile
          label="默认增值税率"
          value={`${pricingRule.defaultTaxRate}%`}
          tone="teal"
          icon={<SlidersHorizontal />}
          meta={`${pricingRule.taxRateOptions.length} 档税率`}
        />
        <MetricTile
          label="细分红线规则"
          value={`${enabledRedlinesCount}/${redlines.length}`}
          tone="emerald"
          icon={<ShieldAlert />}
          meta="启用 / 总计"
        />
      </MetricBand>

      <div className="px-3 sm:px-4 lg:px-6">
        <SurfaceCard
          title="全局报价参数"
          icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          badge={isPricingDirty ? '未保存' : '已生效'}
          badgeTone={isPricingDirty ? 'amber' : 'emerald'}
          extra={
            <>
              <button
                type="button"
                disabled={!isPricingDirty || savingRule}
                onClick={() => setPricingRule(savedPricingSnapshot)}
                className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                还原
              </button>
              <button
                type="button"
                disabled={savingRule || (!isPricingDirty && !savedFlash)}
                onClick={() => void handleSavePricingRule()}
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
                    {savingRule ? '保存中...' : '保存规则'}
                  </>
                )}
              </button>
            </>
          }
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-600">默认毛利红线</span>
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={pricingRule.defaultMarginRedlinePct}
                  onChange={(e) =>
                    setPricingRule((prev) => ({
                      ...prev,
                      defaultMarginRedlinePct: Number(e.target.value) || 0,
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white pl-3 pr-8 text-sm font-semibold tabular-nums text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                  %
                </span>
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-600">特价折扣触发线</span>
              <div className="relative">
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={pricingRule.specialDiscountThresholdPct}
                  onChange={(e) =>
                    setPricingRule((prev) => ({
                      ...prev,
                      specialDiscountThresholdPct: Number(e.target.value) || 0,
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white pl-3 pr-8 text-sm font-semibold tabular-nums text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-400">
                  %
                </span>
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-600">默认适用税率</span>
              <select
                value={pricingRule.defaultTaxRate}
                onChange={(e) =>
                  setPricingRule((prev) => ({
                    ...prev,
                    defaultTaxRate: Number(e.target.value),
                  }))
                }
                className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-sm font-semibold tabular-nums text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
              >
                {Array.from(
                  new Set([pricingRule.defaultTaxRate, ...pricingRule.taxRateOptions])
                )
                  .sort((a, b) => b - a)
                  .map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}%
                    </option>
                  ))}
              </select>
            </label>

            <div className="flex flex-col justify-between space-y-1.5">
              <span className="text-xs font-medium text-slate-600">特价单必传原厂批文</span>
              <div className="flex h-9 items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3">
                <span className="text-xs font-medium text-slate-700">
                  {pricingRule.requireVoucherForSpecial ? '必须上传凭证' : '允许后补'}
                </span>
                <SpringSwitch
                  checked={pricingRule.requireVoucherForSpecial}
                  onChange={(checked) =>
                    setPricingRule((prev) => ({ ...prev, requireVoucherForSpecial: checked }))
                  }
                  ariaLabel="特价单必传原厂批文"
                />
              </div>
            </div>
          </div>

          <div className="mt-4 divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
            <TagEditorRow
              label="可选税率档位"
              items={pricingRule.taxRateOptions.map(String)}
              placeholder="输入税率如 3"
              numeric
              suffix="%"
              onAdd={(val) => {
                const n = Number(val);
                if (pricingRule.taxRateOptions.includes(n)) return;
                setPricingRule((prev) => ({
                  ...prev,
                  taxRateOptions: [...prev.taxRateOptions, n].sort((a, b) => b - a),
                }));
              }}
              onRemove={(val) => {
                const n = Number(val);
                if (pricingRule.taxRateOptions.length <= 1) {
                  pushToast('至少保留一档税率', 'warning');
                  return;
                }
                const next = pricingRule.taxRateOptions.filter((r) => r !== n);
                setPricingRule((prev) => ({
                  ...prev,
                  taxRateOptions: next,
                  defaultTaxRate: next.includes(prev.defaultTaxRate)
                    ? prev.defaultTaxRate
                    : next[0],
                }));
              }}
            />

            <TagEditorRow
              label="业务类型预设"
              items={pricingRule.businessTypeOptions}
              placeholder="新增业务类型"
              onAdd={(val) => {
                if (pricingRule.businessTypeOptions.includes(val)) return;
                setPricingRule((prev) => ({
                  ...prev,
                  businessTypeOptions: [...prev.businessTypeOptions, val],
                }));
              }}
              onRemove={(val) => {
                setPricingRule((prev) => ({
                  ...prev,
                  businessTypeOptions: prev.businessTypeOptions.filter((x) => x !== val),
                }));
              }}
            />

            <TagEditorRow
              label="服务类型预设"
              items={pricingRule.serviceTypeOptions}
              placeholder="新增服务类型"
              onAdd={(val) => {
                if (pricingRule.serviceTypeOptions.includes(val)) return;
                setPricingRule((prev) => ({
                  ...prev,
                  serviceTypeOptions: [...prev.serviceTypeOptions, val],
                }));
              }}
              onRemove={(val) => {
                setPricingRule((prev) => ({
                  ...prev,
                  serviceTypeOptions: prev.serviceTypeOptions.filter((x) => x !== val),
                }));
              }}
            />

            <TagEditorRow
              label="常用账期预设"
              items={pricingRule.paymentTermPresets}
              placeholder="如 月结30天"
              onAdd={(val) => {
                if (pricingRule.paymentTermPresets.includes(val)) return;
                setPricingRule((prev) => ({
                  ...prev,
                  paymentTermPresets: [...prev.paymentTermPresets, val],
                }));
              }}
              onRemove={(val) => {
                setPricingRule((prev) => ({
                  ...prev,
                  paymentTermPresets: prev.paymentTermPresets.filter((x) => x !== val),
                }));
              }}
            />
          </div>
        </SurfaceCard>
      </div>

      <DataTableCard>
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-5 sm:py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-semibold text-slate-900">
              产品线 × 品牌毛利红线矩阵
            </span>
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索产品线、品牌、备注..."
              widthClass="w-44 sm:w-56"
            />
            <FilterPillGroup
              value={statusFilter}
              onChange={(v) => setStatusFilter(v as 'all' | 'enabled' | 'disabled')}
              layoutId="margin-redline-status-filter"
              options={[
                { value: 'all', label: '全部', count: redlines.length },
                { value: 'enabled', label: '已启用', count: enabledRedlinesCount },
                {
                  value: 'disabled',
                  label: '已停用',
                  count: redlines.length - enabledRedlinesCount,
                },
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || savingLabor || savingRule}
              onClick={() => {
                if (isPricingDirty || isLaborDirty) {
                  pushToast('请先保存报价参数和成本表的修改', 'warning');
                  return;
                }
                void loadAll();
              }}
              className="oa-btn-ghost h-8 px-2.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
            <button
              type="button"
              onClick={openCreateDrawer}
              className="oa-btn-brand h-8 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新建红线
            </button>
          </div>
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500">
                <th className="py-2.5 pl-5 pr-3">产品线</th>
                <th className="px-3 py-2.5">原厂品牌</th>
                <th className="px-3 py-2.5 text-right">最低毛利红线</th>
                <th className="px-3 py-2.5 text-center">状态</th>
                <th className="px-3 py-2.5">备注</th>
                <th className="px-3 py-2.5">更新时间</th>
                <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeletonRows cols={7} rows={5} />
              ) : filteredRedlines.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={<ShieldAlert className="h-5 w-5 text-[#2356D8]" />}
                      title={keyword || statusFilter !== 'all' ? '未找到匹配的毛利红线' : '暂无毛利红线规则'}
                      action={
                        keyword || statusFilter !== 'all' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setKeyword('');
                              setStatusFilter('all');
                            }}
                            className="oa-btn-ghost h-8 px-3 text-xs"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            重置筛选
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={openCreateDrawer}
                            className="oa-btn-brand h-8 px-3.5 text-xs"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            新建红线
                          </button>
                        )
                      }
                    />
                  </td>
                </tr>
              ) : (
                filteredRedlines.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-[#EDF2F7] transition-colors last:border-b-0 hover:bg-[#F8FAFF]"
                  >
                    <td className="py-3 pl-5 pr-3 font-medium text-slate-900">
                      {row.productLine ? (
                        row.productLine
                      ) : (
                        <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
                          全产品线
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {row.vendorBrand ? (
                        <VendorLogo brand={row.vendorBrand} size="xs" variant="pill" />
                      ) : (
                        <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
                          全品牌
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-xs font-bold tabular-nums ${
                          row.minMarginPct >= 25
                            ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80'
                            : row.minMarginPct >= pricingRule.defaultMarginRedlinePct
                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                            : 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80'
                        }`}
                      >
                        {row.minMarginPct.toFixed(1)}%
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <div className="inline-flex items-center gap-2">
                        <SpringSwitch
                          checked={row.enabled}
                          onChange={(checked) => void handleToggleRedline(row, checked)}
                          ariaLabel={`切换 ${row.productLine || '全产品线'} 红线状态`}
                        />
                        <StatusBadge value={row.enabled ? '已启用' : '已停用'} />
                      </div>
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-3 text-slate-500">
                      {row.remark || '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] tabular-nums text-slate-400">
                      {row.updatedAt ? row.updatedAt.slice(0, 16).replace('T', ' ') : '—'}
                    </td>
                    <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <ActionPill variant="neutral" onClick={() => openEditDrawer(row)}>
                          编辑
                        </ActionPill>
                        <Popconfirm
                          title="确认删除该红线规则？"
                          okText="删除"
                          cancelText="取消"
                          okButtonProps={{ danger: true }}
                          onConfirm={() => handleDeleteRedline(row)}
                        >
                          <button
                            type="button"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                            title="删除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </Popconfirm>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* 手机端毛利红线卡片流 */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {loading ? (
            [1, 2, 3].map((i) => (
              <div key={i} className="space-y-2 p-3.5">
                <div className="flex justify-between">
                  <span className="oa-skeleton h-4 w-32 rounded" />
                  <span className="oa-skeleton h-5 w-14 rounded-md" />
                </div>
                <span className="oa-skeleton block h-3 w-48 rounded" />
              </div>
            ))
          ) : filteredRedlines.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="h-5 w-5 text-[#2356D8]" />}
              title={keyword || statusFilter !== 'all' ? '未找到匹配的毛利红线' : '暂无毛利红线规则'}
              action={
                <button type="button" onClick={openCreateDrawer} className="oa-btn-brand h-8 px-3.5 text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  新建红线
                </button>
              }
            />
          ) : (
            filteredRedlines.map((row) => (
              <div key={row.id} className="space-y-2.5 p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900">{row.productLine || '全产品线'}</span>
                    {row.vendorBrand ? (
                      <VendorLogo brand={row.vendorBrand} size="xs" variant="pill" />
                    ) : (
                      <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] text-slate-500">
                        全品牌
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 rounded-md bg-[#EEF3FF] px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-[#1D46B8]">
                    {row.minMarginPct.toFixed(1)}%
                  </span>
                </div>
                {row.remark && <div className="text-[11.5px] text-slate-500">{row.remark}</div>}
                <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2">
                  <div className="inline-flex items-center gap-2">
                    <SpringSwitch
                      checked={row.enabled}
                      onChange={(checked) => void handleToggleRedline(row, checked)}
                      ariaLabel={`切换 ${row.productLine || '全产品线'} 红线状态`}
                    />
                    <StatusBadge value={row.enabled ? '已启用' : '已停用'} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditDrawer(row)}
                      className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                    >
                      编辑
                    </button>
                    <Popconfirm
                      title="确认删除该红线规则？"
                      okText="删除"
                      cancelText="取消"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => handleDeleteRedline(row)}
                    >
                      <button
                        type="button"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        aria-label="删除"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </Popconfirm>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </DataTableCard>

      {/* 技术岗位人天标准成本表维护区 */}
      <div className="px-3 pb-6 sm:px-4 lg:px-6">
        <SurfaceCard
          title="技术岗位人天标准成本表"
          icon={<Clock className="h-3.5 w-3.5" />}
          badge={isLaborDirty ? '未保存' : '已生效'}
          badgeTone={isLaborDirty ? 'amber' : 'emerald'}
          extra={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAddLaborRate}
                className="oa-btn-ghost h-8 px-2.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                新增岗位档位
              </button>
              <button
                type="button"
                disabled={savingLabor || !isLaborDirty}
                onClick={() => void handleSaveLaborRates()}
                className="oa-btn-brand h-8 px-3.5 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {savingLabor ? '保存中...' : '保存成本表'}
              </button>
            </div>
          }
        >
        <div className="hidden overflow-x-auto md:block">
          <table aria-label="岗位成本表" className="w-full min-w-[810px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EDF2F7] text-[11px] font-medium text-slate-500">
                <th className="py-2 pr-3">岗位序列</th>
                <th className="py-2 px-3">职级档位</th>
                <th className="py-2 px-3 text-right">日成本 (¥/人天)</th>
                <th className="py-2 px-3 text-right">折算时薪 (¥/小时)</th>
                <th className="py-2 px-3">备注说明</th>
                <th className="w-12 py-2 pl-2 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {laborRates.map((row) => {
                const locked = isSavedRate(row.id);
                return (
                <tr key={row.id} className="hover:bg-[#FAFBFD]">
                  <td className="py-2.5 pr-3">
                    {locked ? (
                      <span className="inline-flex h-8 items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 text-xs font-semibold text-slate-800">
                        {row.roleTrack}
                      </span>
                    ) : (
                      <select
                        value={row.roleTrack}
                        onChange={(e) =>
                          setLaborRates((prev) =>
                            prev.map((it) =>
                              it.id === row.id ? { ...it, roleTrack: e.target.value } : it
                            )
                          )
                        }
                        className="oa-input h-8 w-auto py-1 text-xs"
                      >
                        {['售前序列', '交付序列', '售后序列', '销售序列'].map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    {locked ? (
                      <span className="inline-flex h-8 items-center rounded-lg border border-[#DCE4F0] bg-[#EEF3FF]/55 px-2.5 text-xs font-semibold text-[#1D46B8]">
                        {row.gradeLevel}
                      </span>
                    ) : (
                      <select
                        value={row.gradeLevel}
                        onChange={(e) =>
                          setLaborRates((prev) =>
                            prev.map((it) =>
                              it.id === row.id ? { ...it, gradeLevel: e.target.value } : it
                            )
                          )
                        }
                        className="oa-input h-8 w-auto py-1 text-xs"
                      >
                        {['专家/高级', '中级/骨干', '标准'].map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={row.dailyCostYuan}
                      onChange={(e) => {
                        const daily = Math.max(0, Number(e.target.value) || 0);
                        setLaborRates((prev) =>
                          prev.map((it) =>
                            it.id === row.id
                              ? {
                                  ...it,
                                  dailyCostYuan: daily,
                                  hourlyCostYuan: Number((daily / 8).toFixed(2)),
                                }
                              : it
                          )
                        );
                      }}
                      className="oa-input ml-auto h-8 w-28 py-1 text-right text-xs font-semibold tabular-nums"
                    />
                  </td>
                  <td className="py-2.5 px-3 text-right font-semibold tabular-nums text-slate-600">
                    ¥{(row.dailyCostYuan / 8).toFixed(2)}
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      type="text"
                      value={row.remark}
                      onChange={(e) =>
                        setLaborRates((prev) =>
                          prev.map((it) =>
                            it.id === row.id ? { ...it, remark: e.target.value } : it
                          )
                        )
                      }
                      placeholder="选填"
                      className="oa-input h-8 min-w-[180px] py-1 text-xs"
                    />
                  </td>
                  <td className="py-2.5 pl-2 text-right">
                    {!locked ? (
                      <button
                        type="button"
                        disabled={laborRates.length <= 1}
                        onClick={() =>
                          setLaborRates((prev) => prev.filter((it) => it.id !== row.id))
                        }
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35"
                        aria-label="删除岗位档位"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-300">—</span>
                    )}
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {laborRates.map((row) => {
            const locked = isSavedRate(row.id);
            return (
            <div key={row.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {locked ? (
                    <>
                      <span className="inline-flex h-7 items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs font-semibold text-slate-800">
                        {row.roleTrack}
                      </span>
                      <span className="inline-flex h-7 items-center rounded-md border border-[#DCE4F0] bg-[#EEF3FF]/60 px-2 text-xs font-semibold text-[#1D46B8]">
                        {row.gradeLevel}
                      </span>
                    </>
                  ) : (
                    <>
                      <select
                        value={row.roleTrack}
                        onChange={(e) =>
                          setLaborRates((prev) =>
                            prev.map((it) =>
                              it.id === row.id ? { ...it, roleTrack: e.target.value } : it
                            )
                          )
                        }
                        className="oa-input h-8 w-auto py-1 text-xs"
                      >
                        {['售前序列', '交付序列', '售后序列', '销售序列'].map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                      <select
                        value={row.gradeLevel}
                        onChange={(e) =>
                          setLaborRates((prev) =>
                            prev.map((it) =>
                              it.id === row.id ? { ...it, gradeLevel: e.target.value } : it
                            )
                          )
                        }
                        className="oa-input h-8 w-auto py-1 text-xs"
                      >
                        {['专家/高级', '中级/骨干', '标准'].map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </div>
                {!locked && (
                  <button
                    type="button"
                    disabled={laborRates.length <= 1}
                    onClick={() => setLaborRates((prev) => prev.filter((it) => it.id !== row.id))}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-35"
                    aria-label="删除"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-3 text-xs tabular-nums">
                <label className="flex items-center gap-1.5 text-slate-600">
                  <span>日成本 ¥</span>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={row.dailyCostYuan}
                    onChange={(e) => {
                      const daily = Math.max(0, Number(e.target.value) || 0);
                      setLaborRates((prev) =>
                        prev.map((it) =>
                          it.id === row.id
                            ? { ...it, dailyCostYuan: daily, hourlyCostYuan: Number((daily / 8).toFixed(2)) }
                            : it
                        )
                      );
                    }}
                    className="oa-input h-8 w-24 py-1 text-right text-xs font-semibold tabular-nums"
                  />
                </label>
                <span className="font-medium text-slate-500">时薪 ¥{(row.dailyCostYuan / 8).toFixed(2)}</span>
              </div>
            </div>
            );
          })}
        </div>
        </SurfaceCard>
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => !submitting && setDrawerOpen(false)}
        title={editingItem ? '编辑毛利红线' : '新建毛利红线'}
        widthClass="max-w-lg"
        footer={
          <>
            <span className="text-xs text-slate-500">
              {formState.productLine || '全产品线'} × {formState.vendorBrand || '全品牌'} ·{' '}
              <strong className="tabular-nums text-[#2356D8]">{formState.minMarginPct}%</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDrawerOpen(false)}
                className="oa-btn-ghost h-8 px-3 text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitDrawer()}
                className="oa-btn-brand h-8 px-4 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                {submitting ? '保存中...' : '保存'}
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <DrawerSection title="匹配维度与阈值" icon={<Percent className="h-3.5 w-3.5" />}>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">产品线</label>
                <input
                  type="text"
                  aria-label="产品线" value={formState.productLine}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, productLine: e.target.value }))
                  }
                  placeholder="留空表示适用全部产品线"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {COMMON_PRODUCT_LINES.map((pl) => (
                    <button
                      key={pl}
                      type="button"
                      aria-pressed={formState.productLine === pl} onClick={() => setFormState((prev) => ({ ...prev, productLine: pl }))}
                      className={`rounded-md px-2 py-0.5 text-[11px] transition ${
                        formState.productLine === pl
                          ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                          : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E8EEF6]'
                      }`}
                    >
                      {pl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">原厂品牌</label>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="原厂品牌" value={formState.vendorBrand}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, vendorBrand: e.target.value }))
                    }
                    className="h-9 flex-1 rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                  >
                    <option value="">全品牌通用</option>
                    {vendors.map((v) => (
                      <option key={v.vendorCode} value={v.displayName}>
                        {v.displayName}
                      </option>
                    ))}
                  </select>
                  {formState.vendorBrand && (
                    <VendorLogo brand={formState.vendorBrand} size="sm" variant="pill" />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">最低毛利红线 (%)</label>
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      aria-label="毛利红线百分比" value={formState.minMarginPct}
                      onChange={(e) =>
                        setFormState((prev) => ({
                          ...prev,
                          minMarginPct: Number(e.target.value) || 0,
                        }))
                      }
                      className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white pl-3 pr-8 text-sm font-semibold tabular-nums text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      %
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700">启用状态</label>
                  <div className="flex h-9 items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3">
                    <span className="text-xs text-slate-700">
                      {formState.enabled ? '已启用' : '已停用'}
                    </span>
                    <SpringSwitch
                      checked={formState.enabled}
                      onChange={(enabled) => setFormState((prev) => ({ ...prev, enabled }))}
                      ariaLabel="启用该毛利红线"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">备注</label>
                <input
                  type="text"
                  aria-label="备注" value={formState.remark}
                  onChange={(e) => setFormState((prev) => ({ ...prev, remark: e.target.value }))}
                  placeholder="选填"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                />
              </div>
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </div>
  );
};
