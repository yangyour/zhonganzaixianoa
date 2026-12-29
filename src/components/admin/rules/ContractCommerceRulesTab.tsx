import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Popconfirm } from 'antd';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Building2,
  Check,
  CheckCircle2,
  FileSignature,
  FileText,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Star,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { IS_DMP } from '@/config/productLine';
import {
  createDictionaryItem,
  deleteDictionaryItem,
  listDictionaries,
  type DictEntryItem,
} from '@/services/api/adminSystem.api';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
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
import { CodeChip } from '@/components/ui/TableKit';
import {
  DEFAULT_COMMERCE_RULE_SET,
  createContractTemplate,
  deleteContractTemplate,
  getRuleSet,
  listContractTemplates,
  saveRuleSet,
  updateContractTemplate,
  type CommerceRuleSet,
  type ContractClauseItem,
  type ContractPaymentMilestone,
  type ContractTemplateItem,
  type UpsertContractTemplatePayload,
} from '@/services/api/businessRules.api';
import { useOAStore } from '@/store/OAStoreContext';

const TEMPLATE_TYPE_LABELS: Record<ContractTemplateItem['templateType'], string> = {
  sales: '产品购销',
  service: '维保服务',
  custom: '自定义',
};

function createBlankTemplateDraft(): UpsertContractTemplatePayload {
  return {
    code: '',
    name: '',
    templateType: 'sales',
    isDefault: false,
    enabled: true,
    companyName: '深圳市众安信息技术有限公司',
    taxNo: '91440300MA5D88291X',
    bankName: '招商银行深圳高新园支行',
    bankAccount: '',
    sealText: '合同专用章',
    sealCode: '',
    paymentMilestones: [
      { name: '首付款', ratio: 30, trigger: '本合同生效后 5 个工作日内' },
      { name: '到货款', ratio: 60, trigger: '设备运抵指定机房并签收后 10 个工作日内' },
      { name: '验收尾款', ratio: 10, trigger: '终验合格且开具全额增值税专用发票后' },
    ],
    clauses: [
      {
        title: '交付验收与质保服务',
        content: '乙方按约定工期完成供货、调试及验收交付，质保期内提供 7×24 小时技术支持。',
      },
      {
        title: '保密义务与生效条款',
        content: '双方对合同价格及业务信息承担保密义务，本合同自双方盖章之日起生效。',
      },
    ],
  };
}

export const ContractCommerceRulesTab: React.FC<{
  onDraftState?: (dirty: boolean, saving: boolean) => void;
}> = ({ onDraftState }) => {
  const { pushToast } = useOAStore();
  const navigate = useNavigate();

  const [templates, setTemplates] = useState<ContractTemplateItem[]>([]);
  const [commerceRule, setCommerceRule] = useState<CommerceRuleSet>(DEFAULT_COMMERCE_RULE_SET);
  const [savedCommerceSnapshot, setSavedCommerceSnapshot] =
    useState<CommerceRuleSet>(DEFAULT_COMMERCE_RULE_SET);
  const [rejectReasons, setRejectReasons] = useState<DictEntryItem[]>([]);
  const [newRejectReason, setNewRejectReason] = useState('');
  const [newAbnormalType, setNewAbnormalType] = useState('');
  const [rejectBusy, setRejectBusy] = useState(false);

  const [loading, setLoading] = useState(true);
  const [savingCommerce, setSavingCommerce] = useState(false);
  const [savedCommerceFlash, setSavedCommerceFlash] = useState(false);

  const [keyword, setKeyword] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'sales' | 'service' | 'custom'>('all');

  // 商务规则标签输入草稿
  const [newInvoiceLabel, setNewInvoiceLabel] = useState('');
  const [newInvoiceTax, setNewInvoiceTax] = useState('13');
  const [newWarehouse, setNewWarehouse] = useState('');
  const [newWarrantyYear, setNewWarrantyYear] = useState('');

  // 模板抽屉状态
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<ContractTemplateItem | null>(null);
  const [draft, setDraft] = useState<UpsertContractTemplatePayload>(createBlankTemplateDraft);
  const [submittingTpl, setSubmittingTpl] = useState(false);

  const loadAll = useCallback(async (keepRuleDraft = false) => {
    setLoading(true);
    try {
      const [tplList, ruleData, dicts] = await Promise.all([
        listContractTemplates(),
        getRuleSet<CommerceRuleSet>('commerce', DEFAULT_COMMERCE_RULE_SET),
        listDictionaries({ keyword: 'com_reject_reason' }).catch(() => []),
      ]);
      setTemplates(tplList);
      if (!keepRuleDraft) {
        setCommerceRule(ruleData);
        setSavedCommerceSnapshot(ruleData);
      }
      const rejectDict = dicts.find((d) => d.code === 'com_reject_reason');
      if (rejectDict) setRejectReasons(rejectDict.entries);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '加载合同与财务规则失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  const handleAddRejectReason = async () => {
    const label = newRejectReason.trim();
    if (!label || rejectBusy) return;
    setRejectBusy(true);
    try {
      const updated = await createDictionaryItem('com_reject_reason', {
        code: label,
        label,
        sort: rejectReasons.length + 1,
      });
      setRejectReasons(updated.entries);
      setNewRejectReason('');
      pushToast(`已新增合同驳回细项「${label}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '添加失败', 'error');
    } finally {
      setRejectBusy(false);
    }
  };

  const handleRemoveRejectReason = async (item: DictEntryItem) => {
    if (rejectBusy || rejectReasons.length <= 1) return;
    setRejectBusy(true);
    try {
      const updated = await deleteDictionaryItem('com_reject_reason', item.id);
      setRejectReasons(updated.entries);
      pushToast(`已移除驳回细项「${item.label}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '移除失败', 'error');
    } finally {
      setRejectBusy(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const isCommerceDirty = useMemo(
    () => JSON.stringify(commerceRule) !== JSON.stringify(savedCommerceSnapshot),
    [commerceRule, savedCommerceSnapshot]
  );

  React.useEffect(() => {
    onDraftState?.(isCommerceDirty, savingCommerce);
  }, [onDraftState, isCommerceDirty, savingCommerce]);

  const filteredTemplates = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return templates.filter((t) => {
      if (typeFilter !== 'all' && t.templateType !== typeFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q) ||
        t.companyName.toLowerCase().includes(q)
      );
    });
  }, [templates, keyword, typeFilter]);

  const enabledTemplateCount = useMemo(
    () => templates.filter((t) => t.enabled).length,
    [templates]
  );

  const milestoneRatioSum = useMemo(
    () =>
      Math.round(
        draft.paymentMilestones.reduce((sum, m) => sum + (Number(m.ratio) || 0), 0) * 100
      ) / 100,
    [draft.paymentMilestones]
  );

  const isMilestoneValid = draft.paymentMilestones.length === 0 || milestoneRatioSum === 100;

  const openCreateDrawer = () => {
    setEditingTpl(null);
    setDraft(createBlankTemplateDraft());
    setDrawerOpen(true);
  };

  const openEditDrawer = (tpl: ContractTemplateItem) => {
    setEditingTpl(tpl);
    setDraft({
      code: tpl.code,
      name: tpl.name,
      templateType: tpl.templateType,
      isDefault: tpl.isDefault,
      enabled: tpl.enabled,
      companyName: tpl.companyName,
      taxNo: tpl.taxNo,
      bankName: tpl.bankName,
      bankAccount: tpl.bankAccount,
      sealText: tpl.sealText,
      sealCode: tpl.sealCode,
      paymentMilestones: tpl.paymentMilestones.map((m) => ({ ...m })),
      clauses: tpl.clauses.map((c) => ({ ...c })),
    });
    setDrawerOpen(true);
  };

  const handleSetDefault = async (tpl: ContractTemplateItem) => {
    if (tpl.isDefault) return;
    try {
      await updateContractTemplate(tpl.id, {
        code: tpl.code,
        name: tpl.name,
        templateType: tpl.templateType,
        isDefault: true,
        enabled: true,
        companyName: tpl.companyName,
        taxNo: tpl.taxNo,
        bankName: tpl.bankName,
        bankAccount: tpl.bankAccount,
        sealText: tpl.sealText,
        sealCode: tpl.sealCode,
        paymentMilestones: tpl.paymentMilestones,
        clauses: tpl.clauses,
      });
      await loadAll(isCommerceDirty);
      pushToast(`已将「${tpl.name}」设为默认模板`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '设置默认模板失败', 'error');
    }
  };

  const handleToggleEnabled = async (tpl: ContractTemplateItem, enabled: boolean) => {
    if (!enabled && tpl.isDefault) {
      pushToast('默认模板不可直接停用，请先将其他模板设为默认', 'warning');
      return;
    }
    setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? { ...t, enabled } : t)));
    try {
      const updated = await updateContractTemplate(tpl.id, {
        code: tpl.code,
        name: tpl.name,
        templateType: tpl.templateType,
        isDefault: tpl.isDefault,
        enabled,
        companyName: tpl.companyName,
        taxNo: tpl.taxNo,
        bankName: tpl.bankName,
        bankAccount: tpl.bankAccount,
        sealText: tpl.sealText,
        sealCode: tpl.sealCode,
        paymentMilestones: tpl.paymentMilestones,
        clauses: tpl.clauses,
      });
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? updated : t)));
      pushToast(enabled ? '已启用合同模板' : '已停用合同模板', 'success');
    } catch (err) {
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? tpl : t)));
      pushToast(err instanceof Error ? err.message : '切换模板状态失败', 'error');
    }
  };

  const handleDeleteTemplate = async (tpl: ContractTemplateItem) => {
    try {
      await deleteContractTemplate(tpl.id);
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
      pushToast(`已删除模板「${tpl.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除模板失败', 'error');
    }
  };

  const handleSaveTemplate = async () => {
    if (submittingTpl) return;
    if (!draft.name.trim()) {
      pushToast('请填写模板名称', 'warning');
      return;
    }
    if (!draft.companyName.trim()) {
      pushToast('请填写我方签约主体名称', 'warning');
      return;
    }
    if (!isMilestoneValid) {
      pushToast(`付款节点比例合计为 ${milestoneRatioSum}%，须等于 100%`, 'warning');
      return;
    }
    if (draft.paymentMilestones.some((m) => !m.name.trim())) {
      pushToast('请补全付款节点名称', 'warning');
      return;
    }
    if (draft.clauses.some((c) => !c.title.trim() || !c.content.trim())) {
      pushToast('请补全法务条款标题与正文', 'warning');
      return;
    }

    const payload: UpsertContractTemplatePayload = {
      ...draft,
      code:
        draft.code.trim() ||
        (draft.templateType === 'custom' ? `tpl_${Date.now()}` : draft.templateType),
      name: draft.name.trim(),
      companyName: draft.companyName.trim(),
      taxNo: draft.taxNo.trim(),
      bankName: draft.bankName.trim(),
      bankAccount: draft.bankAccount.trim(),
      sealText: draft.sealText.trim() || '合同专用章',
      sealCode: draft.sealCode.trim(),
      paymentMilestones: draft.paymentMilestones.map((m) => ({
        name: m.name.trim(),
        ratio: Number(m.ratio) || 0,
        trigger: m.trigger.trim(),
      })),
      clauses: draft.clauses.map((c) => ({
        title: c.title.trim(),
        content: c.content.trim(),
      })),
    };

    setSubmittingTpl(true);
    try {
      if (editingTpl) {
        await updateContractTemplate(editingTpl.id, payload);
        pushToast('合同模板已更新', 'success');
      } else {
        await createContractTemplate(payload);
        pushToast('已新建合同模板', 'success');
      }
      await loadAll(isCommerceDirty);
      setDrawerOpen(false);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存合同模板失败', 'error');
    } finally {
      setSubmittingTpl(false);
    }
  };

  const updateMilestone = (idx: number, patch: Partial<ContractPaymentMilestone>) => {
    setDraft((prev) => ({
      ...prev,
      paymentMilestones: prev.paymentMilestones.map((m, i) => (i === idx ? { ...m, ...patch } : m)),
    }));
  };

  const moveMilestone = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.paymentMilestones.length) return;
    setDraft((prev) => {
      const next = [...prev.paymentMilestones];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, paymentMilestones: next };
    });
  };

  const updateClause = (idx: number, patch: Partial<ContractClauseItem>) => {
    setDraft((prev) => ({
      ...prev,
      clauses: prev.clauses.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }));
  };

  const moveClause = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.clauses.length) return;
    setDraft((prev) => {
      const next = [...prev.clauses];
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, clauses: next };
    });
  };

  const handleSaveCommerceRule = async () => {
    if (commerceRule.overdueWarningDays < 0 || commerceRule.purchaseOverdueWarningDays < 0) {
      pushToast('预警天数不能小于 0', 'warning');
      return;
    }
    if (commerceRule.invoiceTypeOptions.length === 0) {
      pushToast('请至少保留一种票种选项', 'warning');
      return;
    }
    setSavingCommerce(true);
    try {
      const saved = await saveRuleSet<CommerceRuleSet>('commerce', commerceRule);
      setCommerceRule(saved);
      setSavedCommerceSnapshot(saved);
      setSavedCommerceFlash(true);
      window.setTimeout(() => setSavedCommerceFlash(false), 1800);
      pushToast('商务与财务规则已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存商务规则失败', 'error');
    } finally {
      setSavingCommerce(false);
    }
  };

  const handleAddInvoiceOption = () => {
    const label = newInvoiceLabel.trim();
    const taxRate = Number(newInvoiceTax);
    if (!label || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) return;
    if (commerceRule.invoiceTypeOptions.some((o) => o.label === label)) return;
    setCommerceRule((prev) => ({
      ...prev,
      invoiceTypeOptions: [...prev.invoiceTypeOptions, { label, taxRate }],
    }));
    setNewInvoiceLabel('');
  };

  const handleAddWarehouse = () => {
    const name = newWarehouse.trim();
    if (!name || commerceRule.warehouseOptions.includes(name)) return;
    setCommerceRule((prev) => ({
      ...prev,
      warehouseOptions: [...prev.warehouseOptions, name],
    }));
    setNewWarehouse('');
  };

  const handleAddWarrantyYear = () => {
    const yr = Math.round(Number(newWarrantyYear));
    if (!Number.isFinite(yr) || yr <= 0 || yr > 20) return;
    if (commerceRule.warrantyYearOptions.includes(yr)) return;
    setCommerceRule((prev) => ({
      ...prev,
      warrantyYearOptions: [...prev.warrantyYearOptions, yr].sort((a, b) => a - b),
    }));
    setNewWarrantyYear('');
  };

  return (
    <div className="pb-6">
      <MetricBand cols={4}>
        <MetricTile
          label="制式合同模板"
          value={`${enabledTemplateCount}/${templates.length}`}
          tone="brand"
          icon={<FileSignature />}
          meta="启用 / 总计"
          highlight
        />
        <MetricTile
          label="销售临期预警"
          value={commerceRule.overdueWarningDays}
          unit="天"
          tone="amber"
          icon={<Wallet />}
        />
        <MetricTile
          label="采购临期预警"
          value={commerceRule.purchaseOverdueWarningDays}
          unit="天"
          tone="teal"
          icon={<Receipt />}
        />
        <MetricTile
          label="默认开票类型"
          value={commerceRule.defaultInvoiceType || '—'}
          tone="emerald"
          icon={<Building2 />}
          meta={`${commerceRule.warehouseOptions.length} 个仓库`}
        />
      </MetricBand>

      <DataTableCard>
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-5 sm:py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-semibold text-slate-900">制式合同模板</span>
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索模板名、编码、签约主体..."
              widthClass="w-48 sm:w-60"
            />
            <FilterPillGroup
              value={typeFilter}
              onChange={(v) => setTypeFilter(v as 'all' | 'sales' | 'service' | 'custom')}
              layoutId="contract-tpl-type-filter"
              options={[
                { value: 'all', label: '全部', count: templates.length },
                {
                  value: 'sales',
                  label: '产品购销',
                  count: templates.filter((t) => t.templateType === 'sales').length,
                },
                {
                  value: 'service',
                  label: '维保服务',
                  count: templates.filter((t) => t.templateType === 'service').length,
                },
                {
                  value: 'custom',
                  label: '自定义',
                  count: templates.filter((t) => t.templateType === 'custom').length,
                },
              ]}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading || submittingTpl || savingCommerce}
              onClick={() => void loadAll(isCommerceDirty)}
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
              新建模板
            </button>
          </div>
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#EDF2F7] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500">
                <th className="py-2.5 pl-5 pr-3">模板名称</th>
                <th className="px-3 py-2.5">类型</th>
                <th className="px-3 py-2.5">我方签约主体</th>
                <th className="px-3 py-2.5">付款节点</th>
                <th className="px-3 py-2.5 text-right">条款数</th>
                <th className="px-3 py-2.5 text-center">状态</th>
                <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeletonRows cols={7} rows={3} />
              ) : filteredTemplates.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      icon={<FileSignature className="h-5 w-5 text-[#2356D8]" />}
                      title={keyword || typeFilter !== 'all' ? '未找到匹配的合同模板' : '暂无制式合同模板'}
                      action={
                        keyword || typeFilter !== 'all' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setKeyword('');
                              setTypeFilter('all');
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
                            新建模板
                          </button>
                        )
                      }
                    />
                  </td>
                </tr>
              ) : (
                filteredTemplates.map((tpl) => {
                  const ratioSum = tpl.paymentMilestones.reduce((s, m) => s + m.ratio, 0);
                  return (
                    <tr
                      key={tpl.id}
                      className="border-b border-[#EDF2F7] transition-colors last:border-b-0 hover:bg-[#F8FAFF]"
                    >
                      <td className="py-3 pl-5 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{tpl.name}</span>
                          <CodeChip value={tpl.code} />
                          {tpl.isDefault && (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-[#EEF3FF] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
                              <Star className="h-2.5 w-2.5 fill-current" />
                              默认
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded-md bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-[#E2E8F0]">
                          {TEMPLATE_TYPE_LABELS[tpl.templateType]}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="font-medium text-slate-800">{tpl.companyName}</div>
                        <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-slate-400">
                          {tpl.taxNo || '未填税号'}
                        </div>
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        <span className="font-medium text-slate-700">
                          {tpl.paymentMilestones.length} 节点
                        </span>
                        <span
                          className={`ml-1.5 text-[11px] font-semibold ${
                            ratioSum === 100 ? 'text-[#0F8A5F]' : 'text-rose-600'
                          }`}
                        >
                          ({ratioSum}%)
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-700">
                        {tpl.clauses.length} 条
                      </td>
                      <td className="px-3 py-3 text-center">
                        <div className="inline-flex items-center gap-2">
                          <SpringSwitch
                            checked={tpl.enabled}
                            onChange={(checked) => void handleToggleEnabled(tpl, checked)}
                            ariaLabel={`切换 ${tpl.name} 启用状态`}
                          />
                          <StatusBadge value={tpl.enabled ? '已启用' : '已停用'} />
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!tpl.isDefault && (
                            <ActionPill variant="neutral" onClick={() => void handleSetDefault(tpl)}>
                              设默认
                            </ActionPill>
                          )}
                          <ActionPill variant="neutral" onClick={() => openEditDrawer(tpl)}>
                            编辑
                          </ActionPill>
                          <Popconfirm
                            title={`确认删除模板「${tpl.name}」？`}
                            okText="删除"
                            cancelText="取消"
                            okButtonProps={{ danger: true }}
                            onConfirm={() => handleDeleteTemplate(tpl)}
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* 手机端合同模板卡片流 */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {loading ? (
            [1, 2].map((i) => (
              <div key={i} className="space-y-2 p-3.5">
                <span className="oa-skeleton block h-4 w-44 rounded" />
                <span className="oa-skeleton block h-3 w-36 rounded" />
              </div>
            ))
          ) : filteredTemplates.length === 0 ? (
            <EmptyState
              icon={<FileSignature className="h-5 w-5 text-[#2356D8]" />}
              title="暂无匹配的合同模板"
              action={
                <button type="button" onClick={openCreateDrawer} className="oa-btn-brand h-8 px-3.5 text-xs">
                  <Plus className="h-3.5 w-3.5" />
                  新建模板
                </button>
              }
            />
          ) : (
            filteredTemplates.map((tpl) => {
              const ratioSum = tpl.paymentMilestones.reduce((s, m) => s + m.ratio, 0);
              return (
                <div key={tpl.id} className="space-y-2.5 p-3.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{tpl.name}</span>
                        {tpl.isDefault && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                            默认
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">
                        {tpl.companyName} · {tpl.paymentMilestones.length}节点 ({ratioSum}%) · {tpl.clauses.length}条款
                      </div>
                    </div>
                    <span className="shrink-0 rounded bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] text-slate-600">
                      {TEMPLATE_TYPE_LABELS[tpl.templateType]}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2">
                    <div className="inline-flex items-center gap-2">
                      <SpringSwitch
                        checked={tpl.enabled}
                        onChange={(checked) => void handleToggleEnabled(tpl, checked)}
                        ariaLabel={`切换 ${tpl.name} 启用状态`}
                      />
                      <StatusBadge value={tpl.enabled ? '已启用' : '已停用'} />
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!tpl.isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleSetDefault(tpl)}
                          className="oa-btn-ghost h-7 px-2 text-[11px]"
                        >
                          设默认
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditDrawer(tpl)}
                        className="oa-btn-subtle h-7 px-2.5 text-[11px]"
                      >
                        编辑
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </DataTableCard>

      <div className="px-3 sm:px-4 lg:px-6">
        <SurfaceCard
          title="商务与财务规则"
          icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
          badge={isCommerceDirty ? '未保存' : '已生效'}
          badgeTone={isCommerceDirty ? 'amber' : 'emerald'}
          extra={
            <>
              <button
                type="button"
                onClick={() => navigate('/admin/system/workflow-studio?code=wf_sales_contract')}
                className="oa-btn-ghost h-8 px-2.5 text-xs text-[#2356D8]"
              >
                配置合同审批流
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!isCommerceDirty || savingCommerce}
                onClick={() => setCommerceRule(savedCommerceSnapshot)}
                className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                还原
              </button>
              <button
                type="button"
                disabled={savingCommerce || (!isCommerceDirty && !savedCommerceFlash)}
                onClick={() => void handleSaveCommerceRule()}
                className={`h-8 px-3.5 text-xs active:scale-[0.98] ${
                  savedCommerceFlash
                    ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                    : 'oa-btn-brand disabled:opacity-50'
                }`}
              >
                {savedCommerceFlash ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    已保存
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    {savingCommerce ? '保存中...' : '保存规则'}
                  </>
                )}
              </button>
            </>
          }
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-600">销售收款临期预警</span>
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={commerceRule.overdueWarningDays}
                  onChange={(e) =>
                    setCommerceRule((prev) => ({
                      ...prev,
                      overdueWarningDays: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white pl-3 pr-9 text-sm font-semibold tabular-nums text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  天
                </span>
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-600">采购付款临期预警</span>
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={commerceRule.purchaseOverdueWarningDays}
                  onChange={(e) =>
                    setCommerceRule((prev) => ({
                      ...prev,
                      purchaseOverdueWarningDays: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white pl-3 pr-9 text-sm font-semibold tabular-nums text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  天
                </span>
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-600">默认发票类型</span>
              <select
                value={commerceRule.defaultInvoiceType}
                onChange={(e) =>
                  setCommerceRule((prev) => ({ ...prev, defaultInvoiceType: e.target.value }))
                }
                className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs font-semibold text-slate-900 outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
              >
                {commerceRule.invoiceTypeOptions.map((opt) => (
                  <option key={opt.label} value={opt.label}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="mt-4 divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
            {/* 票种与税率选项 */}
            <div className="grid grid-cols-1 gap-2 py-3.5 sm:grid-cols-[136px_1fr] sm:items-start sm:gap-4">
              <div className="pt-1 text-xs font-medium text-slate-600">票种与税率选项</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {commerceRule.invoiceTypeOptions.map((opt) => (
                  <span
                    key={opt.label}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE4F0] bg-[#F8FAFC] px-2 py-1 text-xs font-medium text-slate-700"
                  >
                    <span>{opt.label}</span>
                    <span className="rounded bg-[#EEF3FF] px-1 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                      {opt.taxRate}%
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        if (commerceRule.invoiceTypeOptions.length <= 1) {
                          pushToast('至少保留一种发票类型', 'warning');
                          return;
                        }
                        const next = commerceRule.invoiceTypeOptions.filter(
                          (x) => x.label !== opt.label
                        );
                        setCommerceRule((prev) => ({
                          ...prev,
                          invoiceTypeOptions: next,
                          defaultInvoiceType: next.some((x) => x.label === prev.defaultInvoiceType)
                            ? prev.defaultInvoiceType
                            : next[0].label,
                        }));
                      }}
                      className="rounded text-slate-400 transition hover:text-rose-600"
                      aria-label={`移除 ${opt.label}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={newInvoiceLabel}
                    onChange={(e) => setNewInvoiceLabel(e.target.value)}
                    placeholder="如 纸质专票 9%"
                    className="h-7 w-28 rounded-md border border-dashed border-[#CBD5E1] bg-white px-2 text-xs text-slate-800 outline-none focus:border-[#2356D8]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={newInvoiceTax}
                    onChange={(e) => setNewInvoiceTax(e.target.value)}
                    placeholder="税率"
                    className="h-7 w-14 rounded-md border border-dashed border-[#CBD5E1] bg-white px-2 text-xs tabular-nums text-slate-800 outline-none focus:border-[#2356D8]"
                  />
                  <button
                    type="button"
                    onClick={handleAddInvoiceOption}
                    className="inline-flex h-7 items-center gap-0.5 rounded-md border border-[#D8E1EE] bg-white px-2 text-xs font-medium text-slate-600 transition hover:border-[#2356D8] hover:text-[#2356D8]"
                  >
                    <Plus className="h-3 w-3" />
                    添加
                  </button>
                </div>
              </div>
            </div>

            {/* 默认仓库列表 */}
            <div className="grid grid-cols-1 gap-2 py-3.5 sm:grid-cols-[136px_1fr] sm:items-start sm:gap-4">
              <div className="pt-1 text-xs font-medium text-slate-600">默认仓库列表</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {commerceRule.warehouseOptions.map((wh) => (
                  <span
                    key={wh}
                    className="inline-flex items-center gap-1 rounded-md border border-[#DCE4F0] bg-[#F8FAFC] px-2 py-1 text-xs font-medium text-slate-700"
                  >
                    <span>{wh}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCommerceRule((prev) => ({
                          ...prev,
                          warehouseOptions: prev.warehouseOptions.filter((x) => x !== wh),
                        }))
                      }
                      className="rounded text-slate-400 transition hover:text-rose-600"
                      aria-label={`移除 ${wh}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={newWarehouse}
                    onChange={(e) => setNewWarehouse(e.target.value)}
                    onKeyDown={(e) => {
                      if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                        e.preventDefault();
                        handleAddWarehouse();
                      }
                    }}
                    placeholder="新增仓库名称"
                    className="h-7 w-32 rounded-md border border-dashed border-[#CBD5E1] bg-white px-2 text-xs text-slate-800 outline-none focus:border-[#2356D8]"
                  />
                  <button
                    type="button"
                    onClick={handleAddWarehouse}
                    className="inline-flex h-7 items-center gap-0.5 rounded-md border border-[#D8E1EE] bg-white px-2 text-xs font-medium text-slate-600 transition hover:border-[#2356D8] hover:text-[#2356D8]"
                  >
                    <Plus className="h-3 w-3" />
                    添加
                  </button>
                </div>
              </div>
            </div>

            {/* 维保年限选项 */}
            <div className="grid grid-cols-1 gap-2 py-3.5 sm:grid-cols-[136px_1fr] sm:items-start sm:gap-4">
              <div className="pt-1 text-xs font-medium text-slate-600">维保年限选项</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {commerceRule.warrantyYearOptions.map((yr) => (
                  <span
                    key={yr}
                    className="inline-flex items-center gap-1 rounded-md border border-[#DCE4F0] bg-[#F8FAFC] px-2 py-1 text-xs font-medium tabular-nums text-slate-700"
                  >
                    <span>{yr} 年</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCommerceRule((prev) => ({
                          ...prev,
                          warrantyYearOptions: prev.warrantyYearOptions.filter((x) => x !== yr),
                        }))
                      }
                      className="rounded text-slate-400 transition hover:text-rose-600"
                      aria-label={`移除 ${yr} 年`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <div className="inline-flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={newWarrantyYear}
                    onChange={(e) => setNewWarrantyYear(e.target.value)}
                    onKeyDown={(e) => {
                      if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                        e.preventDefault();
                        handleAddWarrantyYear();
                      }
                    }}
                    placeholder="如 4"
                    className="h-7 w-20 rounded-md border border-dashed border-[#CBD5E1] bg-white px-2 text-xs tabular-nums text-slate-800 outline-none focus:border-[#2356D8]"
                  />
                  <button
                    type="button"
                    onClick={handleAddWarrantyYear}
                    className="inline-flex h-7 items-center gap-0.5 rounded-md border border-[#D8E1EE] bg-white px-2 text-xs font-medium text-slate-600 transition hover:border-[#2356D8] hover:text-[#2356D8]"
                  >
                    <Plus className="h-3 w-3" />
                    添加
                  </button>
                </div>
              </div>
            </div>

            {/* 综合折扣预警与异常合同类型 */}
            <div className="grid grid-cols-1 gap-2 py-3.5 sm:grid-cols-[136px_1fr] sm:items-start sm:gap-4">
              <div className="pt-1.5 text-xs font-medium text-slate-600">异常合同与折扣线</div>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-slate-600">综合折扣低于</span>
                  <div className="relative inline-flex items-center">
                    <input
                      type="number"
                      min={10}
                      max={100}
                      value={commerceRule.discountAlertThresholdPct ?? 75}
                      onChange={(e) =>
                        setCommerceRule((prev) => ({
                          ...prev,
                          discountAlertThresholdPct: Math.max(10, Math.min(100, Number(e.target.value) || 75)),
                        }))
                      }
                      className="oa-input h-8 w-20 py-0 pl-2.5 pr-6 text-right text-xs font-semibold tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-2 text-[11px] font-medium text-slate-400">
                      %
                    </span>
                  </div>
                  <span className="text-slate-500">自动标记特价异常审批</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(commerceRule.abnormalContractTypes || DEFAULT_COMMERCE_RULE_SET.abnormalContractTypes || [])
                    .filter((t) => IS_DMP || !t.includes('渠道'))
                    .map((abType) => (
                      <span
                        key={abType}
                        className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#DCE4F0] bg-[#FAFBFD] px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#BFD5FE] hover:bg-[#F5F8FF]"
                      >
                        <span>{abType}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setCommerceRule((prev) => ({
                              ...prev,
                              abnormalContractTypes: (
                                prev.abnormalContractTypes || DEFAULT_COMMERCE_RULE_SET.abnormalContractTypes || []
                              ).filter((x) => x !== abType),
                            }))
                          }
                          className="rounded text-slate-400 transition hover:text-rose-600"
                          aria-label={`移除 ${abType}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  <div className="inline-flex items-center gap-1">
                    <input
                      type="text"
                      value={newAbnormalType}
                      onChange={(e) => setNewAbnormalType(e.target.value)}
                      onKeyDown={(e) => {
                        if (!e.nativeEvent.isComposing && e.key === 'Enter' && newAbnormalType.trim()) {
                          e.preventDefault();
                          const next = newAbnormalType.trim();
                          setCommerceRule((prev) => {
                            const list = prev.abnormalContractTypes || DEFAULT_COMMERCE_RULE_SET.abnormalContractTypes || [];
                            return list.includes(next) ? prev : { ...prev, abnormalContractTypes: [...list, next] };
                          });
                          setNewAbnormalType('');
                        }
                      }}
                      placeholder="新增异常类型"
                      className="h-7 w-28 rounded-lg border border-dashed border-[#CBD5E1] bg-white px-2.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:w-36 focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const next = newAbnormalType.trim();
                        if (!next) return;
                        setCommerceRule((prev) => {
                          const list = prev.abnormalContractTypes || DEFAULT_COMMERCE_RULE_SET.abnormalContractTypes || [];
                          return list.includes(next) ? prev : { ...prev, abnormalContractTypes: [...list, next] };
                        });
                        setNewAbnormalType('');
                      }}
                      className="oa-btn-ghost h-7 px-2 text-xs active:scale-[0.98]"
                    >
                      <Plus className="h-3 w-3" />
                      添加
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* 合同审批驳回原因字典 */}
            <div className="grid grid-cols-1 gap-2 py-3.5 sm:grid-cols-[136px_1fr] sm:items-start sm:gap-4">
              <div className="pt-1.5 text-xs font-medium text-slate-600">审批驳回细项</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {rejectReasons
                  .filter((r) => IS_DMP || !r.label.includes('渠道'))
                  .map((item) => (
                    <span
                      key={item.id}
                      className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#DCE4F0] bg-[#FAFBFD] px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#BFD5FE] hover:bg-[#F5F8FF]"
                    >
                      <span>{item.label}</span>
                      <button
                        type="button"
                        disabled={rejectBusy || rejectReasons.length <= 1}
                        onClick={() => void handleRemoveRejectReason(item)}
                        className="rounded text-slate-400 transition hover:text-rose-600 disabled:opacity-30"
                        aria-label={`移除 ${item.label}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={newRejectReason}
                    onChange={(e) => setNewRejectReason(e.target.value)}
                    onKeyDown={(e) => {
                      if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                        e.preventDefault();
                        void handleAddRejectReason();
                      }
                    }}
                    placeholder="新增驳回细项"
                    className="h-7 w-28 rounded-lg border border-dashed border-[#CBD5E1] bg-white px-2.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:w-36 focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                  />
                  <button
                    type="button"
                    disabled={rejectBusy || !newRejectReason.trim()}
                    onClick={() => void handleAddRejectReason()}
                    className="oa-btn-ghost h-7 px-2 text-xs active:scale-[0.98] disabled:opacity-45"
                  >
                    <Plus className="h-3 w-3" />
                    添加
                  </button>
                </div>
              </div>
            </div>
          </div>
        </SurfaceCard>
      </div>

      {/* 制式合同模板编辑抽屉 */}
      <Drawer
        open={drawerOpen}
        onClose={() => !submittingTpl && setDrawerOpen(false)}
        title={editingTpl ? `编辑模板 · ${editingTpl.name}` : '新建制式合同模板'}
        widthClass="max-w-3xl"
        footer={
          <>
            <div className="flex items-center gap-1.5 text-xs">
              {isMilestoneValid ? (
                <span className="inline-flex items-center gap-1 font-medium text-[#0F8A5F]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  付款节点合计 {milestoneRatioSum}%
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-rose-600">
                  <AlertCircle className="h-3.5 w-3.5" />
                  付款比例当前 {milestoneRatioSum}%，须等于 100%
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={submittingTpl}
                onClick={() => setDrawerOpen(false)}
                className="oa-btn-ghost h-8 px-3 text-xs"
              >
                取消
              </button>
              <button
                type="button"
                disabled={submittingTpl || !isMilestoneValid}
                onClick={() => void handleSaveTemplate()}
                className="oa-btn-brand h-8 px-4 text-xs disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {submittingTpl ? '保存中...' : '保存模板'}
              </button>
            </div>
          </>
        }
      >
        <div className="space-y-4">
          <DrawerSection title="模板信息与我方签约主体" icon={<Building2 className="h-3.5 w-3.5" />}>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">模板名称</span>
                <input
                  type="text"
                  aria-label="模板名称" value={draft.name}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                  placeholder="如 网络安全产品购销及技术服务合同"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">模板编码</span>
                  <input
                    type="text"
                    aria-label="模板编码" value={draft.code}
                    onChange={(e) => setDraft((p) => ({ ...p, code: e.target.value }))}
                    placeholder="sales / service"
                    className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 font-mono text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">模板类型</span>
                  <select
                    aria-label="模板类型" value={draft.templateType}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        templateType: e.target.value as ContractTemplateItem['templateType'],
                      }))
                    }
                    className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                  >
                    <option value="sales">产品购销</option>
                    <option value="service">维保服务</option>
                    <option value="custom">自定义</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">我方签约主体</span>
                <input
                  type="text"
                  aria-label="签约主体" value={draft.companyName}
                  onChange={(e) => setDraft((p) => ({ ...p, companyName: e.target.value }))}
                  placeholder="公司法定全称"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">统一社会信用代码 / 税号</span>
                <input
                  type="text"
                  aria-label="纳税人识别号" value={draft.taxNo}
                  onChange={(e) => setDraft((p) => ({ ...p, taxNo: e.target.value }))}
                  placeholder="18 位信用代码"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 font-mono text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">开户银行</span>
                <input
                  type="text"
                  aria-label="开户行" value={draft.bankName}
                  onChange={(e) => setDraft((p) => ({ ...p, bankName: e.target.value }))}
                  placeholder="如 招商银行深圳高新园支行"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">银行账号</span>
                <input
                  type="text"
                  aria-label="银行账号" value={draft.bankAccount}
                  onChange={(e) => setDraft((p) => ({ ...p, bankAccount: e.target.value }))}
                  placeholder="对公结算账号"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 font-mono text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">电子印章文字</span>
                <input
                  type="text"
                  aria-label="印章文字" value={draft.sealText}
                  onChange={(e) => setDraft((p) => ({ ...p, sealText: e.target.value }))}
                  placeholder="如 合同专用章"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">印章防伪编码</span>
                <input
                  type="text"
                  aria-label="印章编码" value={draft.sealCode}
                  onChange={(e) => setDraft((p) => ({ ...p, sealCode: e.target.value }))}
                  placeholder="如 4403052026008912"
                  className="h-9 w-full rounded-lg border border-[#D2DCE9] bg-white px-3 font-mono text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                />
              </label>

              <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2">
                <span className="text-xs font-medium text-slate-700">设为同类型默认模板</span>
                <SpringSwitch
                  checked={draft.isDefault}
                  onChange={(checked) =>
                    setDraft((p) => ({
                      ...p,
                      isDefault: checked,
                      enabled: checked ? true : p.enabled,
                    }))
                  }
                  ariaLabel="设为默认模板"
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2">
                <span className="text-xs font-medium text-slate-700">启用状态</span>
                <SpringSwitch
                  checked={draft.enabled}
                  onChange={(checked) =>
                    setDraft((p) => ({
                      ...p,
                      enabled: checked,
                      isDefault: checked ? p.isDefault : false,
                    }))
                  }
                  ariaLabel="启用状态"
                />
              </div>
            </div>
          </DrawerSection>

          <DrawerSection
            title="付款节点比例"
            icon={<Wallet className="h-3.5 w-3.5" />}
            badge={
              <span
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  isMilestoneValid
                    ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80'
                    : 'bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200/80'
                }`}
              >
                合计 {milestoneRatioSum}%
              </span>
            }
            extra={
              <div className="flex items-center gap-1.5">
                {!isMilestoneValid && draft.paymentMilestones.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((p) => {
                        const restSum = p.paymentMilestones
                          .slice(0, -1)
                          .reduce((s, m) => s + (Number(m.ratio) || 0), 0);
                        const lastIdx = p.paymentMilestones.length - 1;
                        return {
                          ...p,
                          paymentMilestones: p.paymentMilestones.map((m, i) =>
                            i === lastIdx ? { ...m, ratio: Math.max(0, 100 - restSum) } : m
                          ),
                        };
                      });
                    }}
                    className="rounded-md bg-[#EEF3FF] px-2 py-1 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FF]"
                  >
                    补齐尾款至 100%
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({
                      ...p,
                      paymentMilestones: [
                        ...p.paymentMilestones,
                        {
                          name: `第 ${p.paymentMilestones.length + 1} 期款`,
                          ratio: Math.max(0, 100 - milestoneRatioSum),
                          trigger: '',
                        },
                      ],
                    }))
                  }
                  className="oa-btn-subtle h-7 px-2.5 text-xs"
                >
                  <Plus className="h-3 w-3" />
                  新增节点
                </button>
              </div>
            }
          >
            {draft.paymentMilestones.length > 0 && (
              <div className="mb-3 flex h-2 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                {draft.paymentMilestones.map((m, idx) => {
                  const palette = ['bg-[#2356D8]', 'bg-[#0E7490]', 'bg-[#0F8A5F]', 'bg-[#4338CA]', 'bg-[#D97706]'];
                  const pct = Math.min(100, Math.max(0, Number(m.ratio) || 0));
                  return (
                    <div
                      key={idx}
                      style={{ width: `${(pct / Math.max(100, milestoneRatioSum)) * 100}%` }}
                      className={`h-full transition-all duration-300 ${
                        milestoneRatioSum > 100 ? 'bg-[#DC2626]' : palette[idx % palette.length]
                      }`}
                    />
                  );
                })}
              </div>
            )}
            <div className="divide-y divide-[#EDF2F7]">
              {draft.paymentMilestones.map((m, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-[120px_84px_1fr_auto] sm:items-center"
                >
                  <input
                    type="text"
                    value={m.name}
                    onChange={(e) => updateMilestone(idx, { name: e.target.value })}
                    placeholder="节点名称"
                    className="h-8 rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs text-slate-900 outline-none focus:border-[#2356D8]"
                  />
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={m.ratio}
                      onChange={(e) =>
                        updateMilestone(idx, { ratio: Math.max(0, Number(e.target.value) || 0) })
                      }
                      className="h-8 w-full rounded-lg border border-[#D2DCE9] bg-white pl-2.5 pr-6 text-right text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-[#2356D8]"
                    />
                    <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                      %
                    </span>
                  </div>
                  <input
                    type="text"
                    value={m.trigger}
                    onChange={(e) => updateMilestone(idx, { trigger: e.target.value })}
                    placeholder="触发条件，如 合同生效后 5 个工作日内"
                    className="h-8 rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs text-slate-700 outline-none focus:border-[#2356D8]"
                  />
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveMilestone(idx, -1)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                      title="上移"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draft.paymentMilestones.length - 1}
                      onClick={() => moveMilestone(idx, 1)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                      title="下移"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({
                          ...p,
                          paymentMilestones: p.paymentMilestones.filter((_, i) => i !== idx),
                        }))
                      }
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="删除节点"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </DrawerSection>

          <DrawerSection
            title="制式法务条款"
            icon={<FileText className="h-3.5 w-3.5" />}
            badge={
              <span className="rounded-md bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                {draft.clauses.length} 条
              </span>
            }
            extra={
              <button
                type="button"
                onClick={() =>
                  setDraft((p) => ({
                    ...p,
                    clauses: [...p.clauses, { title: '', content: '' }],
                  }))
                }
                className="oa-btn-subtle h-7 px-2.5 text-xs"
              >
                <Plus className="h-3 w-3" />
                新增条款
              </button>
            }
          >
            <div className="divide-y divide-[#EDF2F7]">
              {draft.clauses.map((clause, idx) => (
                <div key={idx} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-2">
                    <span className="shrink-0 rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#1D46B8]">
                      #{idx + 1}
                    </span>
                    <input
                      type="text"
                      value={clause.title}
                      onChange={(e) => updateClause(idx, { title: e.target.value })}
                      placeholder="条款标题，如 交付验收与质保服务"
                      className="h-8 flex-1 rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs font-medium text-slate-900 outline-none focus:border-[#2356D8]"
                    />
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveClause(idx, -1)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        title="上移"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draft.clauses.length - 1}
                        onClick={() => moveClause(idx, 1)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        title="下移"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            clauses: p.clauses.filter((_, i) => i !== idx),
                          }))
                        }
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="删除条款"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={clause.content}
                    onChange={(e) => updateClause(idx, { content: e.target.value })}
                    placeholder="条款正文内容..."
                    className="w-full rounded-lg border border-[#D2DCE9] bg-white px-2.5 py-2 text-xs leading-relaxed text-slate-700 outline-none focus:border-[#2356D8]"
                  />
                </div>
              ))}
            </div>
          </DrawerSection>
        </div>
      </Drawer>
    </div>
  );
};
