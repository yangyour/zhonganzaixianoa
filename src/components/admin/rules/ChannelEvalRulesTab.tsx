import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Popconfirm } from 'antd';
import {
  BookOpen,
  Building2,
  Check,
  Layers,
  Loader2,
  Network,
  Package,
  Plus,
  RotateCcw,
  Save,
  Share2,
  Sparkles,
  Trash2,
  Truck,
} from 'lucide-react';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import {
  MetricBand,
  MetricTile,
  STRIPE_TONE_CHIP,
  SegmentedTabs,
  SurfaceCard,
  type StripeTone,
} from '@/components/ui/StripeKit';
import {
  deleteChannelCustomDictItem,
  getChannelCustomDicts,
  getLifecycleMatrixRules,
  saveChannelCustomDictItem,
  saveLifecycleMatrixRules,
  type ChannelCustomDictBundle,
  type ChannelCustomDictItem,
  type LifecycleMatrixRule,
} from '@/services/api/assetChannel.api';
import {
  DEFAULT_CRM_RULE_SET,
  getRuleSet,
  saveRuleSet,
  type CrmChannelRuleSet,
} from '@/services/api/businessRules.api';
import { getOrgSharingPolicy, updateOrgSharingPolicy } from '@/services/api/org.api';
import { useOAStore } from '@/store/OAStoreContext';
import type { OrgMode, OrgSharingPolicy } from '@/types/oa';
import { setActiveOrgMode } from '@/utils/orgModeStore';

type SectionKey = 'dicts' | 'matrix' | 'rebate' | 'sharing';

const DICT_GROUPS: Array<{
  key: keyof ChannelCustomDictBundle;
  code: ChannelCustomDictItem['dictionaryCode'];
  title: string;
  tone: StripeTone;
  dotClass: string;
  placeholder: string;
}> = [
  {
    key: 'coopStages',
    code: 'chn_coop_stage',
    title: '渠道合作阶段',
    tone: 'brand',
    dotClass: 'bg-[#2356D8]',
    placeholder: '新增阶段，如 战略共创',
  },
  {
    key: 'coopLevels',
    code: 'chn_coop_level',
    title: '渠道合作等级',
    tone: 'emerald',
    dotClass: 'bg-[#0F8A5F]',
    placeholder: '新增等级，如 原厂-核心',
  },
  {
    key: 'opsTiers',
    code: 'chn_ops_tier',
    title: '渠道运营分层',
    tone: 'teal',
    dotClass: 'bg-[#0E7490]',
    placeholder: '新增分层，如 种子伙伴',
  },
];

const MATRIX_PALETTE = [
  '#2356D8',
  '#0F8A5F',
  '#0E7490',
  '#4338CA',
  '#D97706',
  '#0284C7',
  '#7C3AED',
];

const SHARING_ITEMS: Array<{
  key: 'shareProducts' | 'shareCustomers' | 'shareSuppliers' | 'shareKnowledgeBase';
  label: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: StripeTone;
}> = [
  {
    key: 'shareProducts',
    label: '跨组织共享产品库',
    detail: '双体系共用产品型号、标准目录与原厂分类',
    icon: Package,
    tone: 'brand',
  },
  {
    key: 'shareCustomers',
    label: '跨组织共享客户主档案',
    detail: '共用终端客户基础档案，商机与合同仍按组织隔离',
    icon: Building2,
    tone: 'emerald',
  },
  {
    key: 'shareSuppliers',
    label: '跨组织共享供应商库',
    detail: '共用上游原厂与供应商主档，便于统一采购对账',
    icon: Truck,
    tone: 'teal',
  },
  {
    key: 'shareKnowledgeBase',
    label: '跨组织共享知识库',
    detail: '公告制度、方案文档与实战案例双体系同步可见',
    icon: BookOpen,
    tone: 'violet',
  },
];

export const ChannelEvalRulesTab: React.FC<{
  onDraftState?: (dirty: boolean, saving: boolean) => void;
}> = ({ onDraftState }) => {
  const { pushToast } = useOAStore();
  const [section, setSection] = useState<SectionKey>('dicts');
  const [loading, setLoading] = useState(true);

  const [dicts, setDicts] = useState<ChannelCustomDictBundle>({
    coopStages: [],
    coopLevels: [],
    opsTiers: [],
  });
  const [dictInputs, setDictInputs] = useState<Record<string, string>>({});
  const [dictBusy, setDictBusy] = useState<string | null>(null);

  const [matrix, setMatrix] = useState<LifecycleMatrixRule[]>([]);
  const [savedMatrix, setSavedMatrix] = useState<LifecycleMatrixRule[]>([]);
  const [savingMatrix, setSavingMatrix] = useState(false);
  const [matrixFlash, setMatrixFlash] = useState(false);

  const [crmRule, setCrmRule] = useState<CrmChannelRuleSet>(DEFAULT_CRM_RULE_SET);
  const [savedCrm, setSavedCrm] = useState<CrmChannelRuleSet>(DEFAULT_CRM_RULE_SET);
  const [savingCrm, setSavingCrm] = useState(false);
  const [crmFlash, setCrmFlash] = useState(false);

  const [sharing, setSharing] = useState<OrgSharingPolicy | null>(null);
  const [savedSharing, setSavedSharing] = useState<OrgSharingPolicy | null>(null);
  const [savingSharing, setSavingSharing] = useState(false);
  const [sharingFlash, setSharingFlash] = useState(false);

  const [loadFailed, setLoadFailed] = useState(false);
  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [d, m, c, s] = await Promise.all([
        getChannelCustomDicts(),
        getLifecycleMatrixRules(),
        getRuleSet<CrmChannelRuleSet>('crm', DEFAULT_CRM_RULE_SET),
        getOrgSharingPolicy(),
      ]);
      setDicts(d);
      setMatrix(m);
      setSavedMatrix(m);
      setCrmRule(c);
      setSavedCrm(c);
      setSharing(s);
      setSavedSharing(s);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载渠道规则失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const weightSum = useMemo(
    () => Math.round(matrix.reduce((sum, r) => sum + Number(r.weightPct || 0), 0) * 10) / 10,
    [matrix]
  );
  const isWeightBalanced = Math.round(weightSum) === 100;
  const isMatrixDirty = useMemo(
    () => JSON.stringify(matrix) !== JSON.stringify(savedMatrix),
    [matrix, savedMatrix]
  );
  const isCrmDirty = useMemo(
    () => JSON.stringify(crmRule) !== JSON.stringify(savedCrm),
    [crmRule, savedCrm]
  );
  const isSharingDirty = useMemo(
    () => JSON.stringify(sharing) !== JSON.stringify(savedSharing),
    [sharing, savedSharing]
  );

  React.useEffect(() => {
    onDraftState?.(isMatrixDirty || isCrmDirty || isSharingDirty, savingMatrix || savingCrm || savingSharing);
  }, [onDraftState, isMatrixDirty, isCrmDirty, isSharingDirty, savingMatrix, savingCrm, savingSharing]);

  const handleAddDictItem = async (code: ChannelCustomDictItem['dictionaryCode']) => {
    const name = (dictInputs[code] || '').trim();
    if (!name || dictBusy) return;
    setDictBusy(code);
    try {
      const next = await saveChannelCustomDictItem({ dictionaryCode: code, name });
      setDicts(next);
      setDictInputs((prev) => ({ ...prev, [code]: '' }));
      pushToast(`已添加「${name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '添加失败', 'error');
    } finally {
      setDictBusy(null);
    }
  };

  const handleDeleteDictItem = async (
    code: ChannelCustomDictItem['dictionaryCode'],
    item: ChannelCustomDictItem
  ) => {
    if (dictBusy) return;
    setDictBusy(item.id);
    try {
      const next = await deleteChannelCustomDictItem(code, item.id);
      setDicts(next);
      pushToast(`已移除「${item.name}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setDictBusy(null);
    }
  };

  const handleSaveMatrix = async () => {
    if (savingMatrix) return;
    if (!isWeightBalanced) {
      pushToast(`7 维权重合计为 ${weightSum}%，请调整为 100%`, 'warning');
      return;
    }
    setSavingMatrix(true);
    try {
      const saved = await saveLifecycleMatrixRules(matrix);
      setMatrix(saved);
      setSavedMatrix(saved);
      setMatrixFlash(true);
      window.setTimeout(() => setMatrixFlash(false), 1800);
      pushToast('渠道生命周期评估矩阵已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存评估矩阵失败', 'error');
    } finally {
      setSavingMatrix(false);
    }
  };

  const handleSaveCrm = async () => {
    if (savingCrm) return;
    setSavingCrm(true);
    try {
      const saved = await saveRuleSet<CrmChannelRuleSet>('crm', crmRule);
      setCrmRule(saved);
      setSavedCrm(saved);
      setCrmFlash(true);
      window.setTimeout(() => setCrmFlash(false), 1800);
      pushToast('渠道返点与授信政策已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSavingCrm(false);
    }
  };

  const handleSaveSharing = async () => {
    if (!sharing || savingSharing) return;
    setSavingSharing(true);
    try {
      const saved = await updateOrgSharingPolicy({
        ...sharing,
        distributorLabel: sharing.distributorLabel.trim() || '总代业务体系',
        resellerLabel: sharing.resellerLabel.trim() || '代理商业务体系',
      });
      if (!saved.enableDualOrg) {
        setActiveOrgMode(saved.defaultOrgMode);
      }
      setSharing(saved);
      setSavedSharing(saved);
      setSharingFlash(true);
      window.setTimeout(() => setSharingFlash(false), 1800);
      pushToast('双组织与主数据共享策略已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存共享策略失败', 'error');
    } finally {
      setSavingSharing(false);
    }
  };

  const handleSyncLevelsToRebate = () => {
    const existing = new Set(crmRule.channelRebateRates.map((r) => r.level));
    const missing = dicts.coopLevels
      .filter((lvl) => !existing.has(lvl.name))
      .map((lvl) => ({ level: lvl.name, rebatePct: 3, defaultTargetWan: 100, creditDays: 15 }));
    if (missing.length === 0) {
      pushToast('全部自定义渠道等级已在返点表中', 'info');
      return;
    }
    setCrmRule((prev) => ({
      ...prev,
      channelRebateRates: [...prev.channelRebateRates, ...missing],
    }));
    pushToast(`已引入 ${missing.length} 个渠道等级，请调整参数后保存`, 'success');
  };

  const sharedCount = sharing
    ? SHARING_ITEMS.filter((item) => sharing[item.key]).length
    : 0;

  if (loadFailed && !loading) {
    return (
      <div role="alert" className="flex flex-col items-center gap-4 py-14 text-sm text-slate-600">
        渠道与评估规则加载失败
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => void loadAll()}>重新加载</button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4 px-3 pb-6 pt-3 sm:px-4 lg:px-6" aria-busy="true">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className="oa-skeleton h-[84px] rounded-xl" />
          ))}
        </div>
        <span className="oa-skeleton block h-72 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <MetricBand cols={4} className="[&>div>div]:!grid-cols-2 lg:[&>div>div]:!grid-cols-4">
        <MetricTile
          label="阶段 / 等级 / 分层"
          value={`${dicts.coopStages.length}/${dicts.coopLevels.length}/${dicts.opsTiers.length}`}
          unit="项"
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
          active={section === 'dicts'}
          onClick={() => setSection('dicts')}
        />
        <MetricTile
          label="生命周期评估矩阵"
          value={matrix.length}
          unit="维"
          meta={`权重 ${weightSum}%`}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone={isWeightBalanced ? 'emerald' : 'amber'}
          progress={Math.min(100, weightSum)}
          active={section === 'matrix'}
          onClick={() => setSection('matrix')}
        />
        <MetricTile
          label="等级返点政策"
          value={crmRule.channelRebateRates.length}
          unit="档"
          icon={<Network className="h-3.5 w-3.5" />}
          tone="teal"
          active={section === 'rebate'}
          onClick={() => setSection('rebate')}
        />
        <MetricTile
          label="双组织体系切换"
          value={sharing?.enableDualOrg ? '已启用' : '单组织'}
          meta={sharing?.enableDualOrg ? `共享 ${sharedCount}/4 主档` : undefined}
          icon={<Share2 className="h-3.5 w-3.5" />}
          tone={sharing?.enableDualOrg ? 'brand' : 'slate'}
          active={section === 'sharing'}
          onClick={() => setSection('sharing')}
        />
      </MetricBand>

      <div className="space-y-4 px-3 sm:px-4 lg:px-6">
        <SegmentedTabs
          value={section}
          onChange={(v) => setSection(v as SectionKey)}
          layoutId="channel-eval-subtabs"
          options={[
            {
              value: 'dicts',
              label: '渠道分层字典',
              count: dicts.coopStages.length + dicts.coopLevels.length + dicts.opsTiers.length,
            },
            { value: 'matrix', label: '7×3 生命周期评估矩阵', count: matrix.length },
            { value: 'rebate', label: '返点与授信政策', count: crmRule.channelRebateRates.length },
            { value: 'sharing', label: '双组织主数据共享' },
          ]}
        />

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={section}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            {section === 'dicts' && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {DICT_GROUPS.map((group) => {
                  const items = dicts[group.key];
                  return (
                    <SurfaceCard
                      key={group.code}
                      title={group.title}
                      tone={group.tone}
                      badge={`${items.length} 项`}
                      badgeTone={group.tone}
                    >
                      <div className="space-y-3 text-xs">
                        <div className="flex items-center gap-2">
                          <input
                            value={dictInputs[group.code] || ''}
                            onChange={(e) =>
                              setDictInputs((prev) => ({ ...prev, [group.code]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (!e.nativeEvent.isComposing && e.key === 'Enter') void handleAddDictItem(group.code);
                            }}
                            placeholder={group.placeholder}
                            className="oa-input h-8 flex-1 py-0 text-xs"
                          />
                          <button
                            type="button"
                            disabled={Boolean(dictBusy) || !(dictInputs[group.code] || '').trim()}
                            onClick={() => void handleAddDictItem(group.code)}
                            className="oa-btn-brand h-8 shrink-0 px-3 text-xs active:scale-[0.98] disabled:opacity-45"
                          >
                            {dictBusy === group.code ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Plus className="h-3.5 w-3.5" />
                            )}
                            新增
                          </button>
                        </div>

                        <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                          {items.map((item, idx) => (
                            <div
                              key={item.id}
                              className="group flex items-center justify-between gap-2 py-2.5 transition-colors hover:bg-[#FAFBFD] first:pt-2.5 last:pb-0.5"
                            >
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#F3F6FA] font-mono text-[10.5px] font-bold tabular-nums text-slate-500">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${group.dotClass}`} />
                                <span className="truncate font-medium text-slate-800">{item.name}</span>
                              </div>
                              <Popconfirm
                                title={`移除「${item.name}」？`}
                                okText="移除"
                                cancelText="取消"
                                okButtonProps={{ danger: true }}
                                disabled={items.length <= 1 || Boolean(dictBusy)}
                                onConfirm={() => void handleDeleteDictItem(group.code, item)}
                              >
                                <button
                                  type="button"
                                  disabled={items.length <= 1 || Boolean(dictBusy)}
                                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-300 opacity-70 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 disabled:pointer-events-none disabled:opacity-20"
                                  aria-label={`移除 ${item.name}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </Popconfirm>
                            </div>
                          ))}
                        </div>
                      </div>
                    </SurfaceCard>
                  );
                })}
              </div>
            )}

            {section === 'matrix' && (
              <SurfaceCard
                title="7 维度 × 3 阶段生命周期评估标准"
                icon={<Sparkles className="h-3.5 w-3.5" />}
                tone="brand"
                badge={
                  isMatrixDirty
                    ? `未保存 · 权重 ${weightSum}%`
                    : isWeightBalanced
                    ? '权重合计 100%'
                    : `权重异常 ${weightSum}%`
                }
                badgeTone={isWeightBalanced ? (isMatrixDirty ? 'amber' : 'emerald') : 'rose'}
                extra={
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!isMatrixDirty || savingMatrix}
                      onClick={() => setMatrix(savedMatrix)}
                      className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-45"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      还原
                    </button>
                    <button
                      type="button"
                      disabled={savingMatrix || (!isMatrixDirty && !matrixFlash)}
                      onClick={() => void handleSaveMatrix()}
                      className={`h-8 px-3.5 text-xs active:scale-[0.98] ${
                        matrixFlash
                          ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                          : 'oa-btn-brand disabled:opacity-50'
                      }`}
                    >
                      {savingMatrix ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : matrixFlash ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      <span>{matrixFlash ? '已保存' : '保存评估矩阵'}</span>
                    </button>
                  </div>
                }
              >
                {/* 7 维权重可视化比例条 */}
                <div className="mb-4 space-y-2 border-b border-[#EDF2F7] pb-4">
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                    {matrix.map((rule, idx) => {
                      const pct = Math.max(0, Number(rule.weightPct || 0));
                      return (
                        <div
                          key={rule.id}
                          style={{
                            width: `${weightSum > 0 ? (pct / Math.max(100, weightSum)) * 100 : 0}%`,
                            backgroundColor: MATRIX_PALETTE[idx % MATRIX_PALETTE.length],
                          }}
                          title={`${rule.dimensionName} ${pct}%`}
                          className="h-full border-r border-white/60 transition-[width] duration-300 last:border-r-0"
                        />
                      );
                    })}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                    {matrix.map((rule, idx) => (
                      <span key={rule.id} className="inline-flex items-center gap-1.5 text-slate-600">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: MATRIX_PALETTE[idx % MATRIX_PALETTE.length] }}
                        />
                        <span className="font-medium text-slate-700">{rule.dimensionName}</span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {rule.weightPct}%
                        </span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[840px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <th className="w-24 py-2.5 pr-3 text-left">评估维度</th>
                        <th className="w-28 py-2.5 pr-3 text-left">权重占比</th>
                        <th className="py-2.5 pr-3 text-left">
                          <span className="inline-flex items-center gap-1.5 text-[#1D46B8]">
                            <span className="h-2 w-2 rounded-full bg-[#2356D8]" />
                            引入期标准
                          </span>
                        </th>
                        <th className="py-2.5 pr-3 text-left">
                          <span className="inline-flex items-center gap-1.5 text-[#0F8A5F]">
                            <span className="h-2 w-2 rounded-full bg-[#0F8A5F]" />
                            成熟期标准
                          </span>
                        </th>
                        <th className="py-2.5 text-left">
                          <span className="inline-flex items-center gap-1.5 text-[#B45309]">
                            <span className="h-2 w-2 rounded-full bg-[#D97706]" />
                            转型期标准
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF2F7]">
                      {matrix.map((rule, idx) => (
                        <tr key={rule.id} className="align-top transition-colors hover:bg-[#FAFBFD]">
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2 pt-1.5 font-semibold text-slate-900">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-[4px]"
                                style={{ backgroundColor: MATRIX_PALETTE[idx % MATRIX_PALETTE.length] }}
                              />
                              <span>{rule.dimensionName}</span>
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            <div className="relative w-24">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={rule.weightPct}
                                onChange={(e) => {
                                  const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                                  setMatrix((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, weightPct: val } : r))
                                  );
                                }}
                                className="oa-input h-8 py-0 pl-2.5 pr-7 text-right text-xs font-semibold tabular-nums"
                              />
                              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-medium text-slate-400">
                                %
                              </span>
                            </div>
                          </td>
                          <td className="py-3 pr-3">
                            <textarea
                              rows={2}
                              value={rule.introCriteria}
                              onChange={(e) =>
                                setMatrix((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, introCriteria: e.target.value } : r))
                                )
                              }
                              className="oa-input min-h-[54px] w-full resize-none px-2.5 py-1.5 text-xs leading-relaxed"
                            />
                          </td>
                          <td className="py-3 pr-3">
                            <textarea
                              rows={2}
                              value={rule.matureCriteria}
                              onChange={(e) =>
                                setMatrix((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, matureCriteria: e.target.value } : r))
                                )
                              }
                              className="oa-input min-h-[54px] w-full resize-none px-2.5 py-1.5 text-xs leading-relaxed"
                            />
                          </td>
                          <td className="py-3">
                            <textarea
                              rows={2}
                              value={rule.transformCriteria}
                              onChange={(e) =>
                                setMatrix((prev) =>
                                  prev.map((r, i) => (i === idx ? { ...r, transformCriteria: e.target.value } : r))
                                )
                              }
                              className="oa-input min-h-[54px] w-full resize-none px-2.5 py-1.5 text-xs leading-relaxed"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SurfaceCard>
            )}

            {section === 'rebate' && (
              <SurfaceCard
                title="动态渠道等级返点、年目标与授信账期"
                icon={<Network className="h-3.5 w-3.5" />}
                tone="teal"
                badge={isCrmDirty ? '未保存' : `${crmRule.channelRebateRates.length} 档`}
                badgeTone={isCrmDirty ? 'amber' : 'emerald'}
                extra={
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSyncLevelsToRebate}
                      className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
                    >
                      <Layers className="h-3.5 w-3.5 text-[#2356D8]" />
                      引入自定义等级
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCrmRule((prev) => ({
                          ...prev,
                          channelRebateRates: [
                            ...prev.channelRebateRates,
                            {
                              level: `自定义等级 ${prev.channelRebateRates.length + 1}`,
                              rebatePct: 3,
                              defaultTargetWan: 100,
                              creditDays: 15,
                            },
                          ],
                        }))
                      }
                      className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      新增一档
                    </button>
                    <button
                      type="button"
                      disabled={savingCrm || (!isCrmDirty && !crmFlash)}
                      onClick={() => void handleSaveCrm()}
                      className={`h-8 px-3.5 text-xs active:scale-[0.98] ${
                        crmFlash
                          ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                          : 'oa-btn-brand disabled:opacity-50'
                      }`}
                    >
                      {savingCrm ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : crmFlash ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      <span>{crmFlash ? '已保存' : '保存政策'}</span>
                    </button>
                  </div>
                }
              >
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        <th className="py-2.5 pr-3 text-left">渠道等级</th>
                        <th className="w-40 py-2.5 pr-3 text-left">阶梯返点比例</th>
                        <th className="w-44 py-2.5 pr-3 text-left">默认年目标</th>
                        <th className="w-40 py-2.5 pr-3 text-left">默认授信账期</th>
                        <th className="w-14 py-2.5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EDF2F7]">
                      {crmRule.channelRebateRates.map((tier, idx) => (
                        <tr key={`${tier.level}-${idx}`} className="transition-colors hover:bg-[#FAFBFD]">
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] font-mono text-[10.5px] font-bold tabular-nums text-[#2356D8]">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <input
                                type="text"
                                value={tier.level}
                                onChange={(e) =>
                                  setCrmRule((prev) => ({
                                    ...prev,
                                    channelRebateRates: prev.channelRebateRates.map((r, i) =>
                                      i === idx ? { ...r, level: e.target.value } : r
                                    ),
                                  }))
                                }
                                className="oa-input h-8 max-w-[200px] py-0 text-xs font-semibold"
                              />
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="relative w-32">
                              <input
                                type="number"
                                min={0}
                                max={50}
                                step="0.5"
                                value={tier.rebatePct}
                                onChange={(e) =>
                                  setCrmRule((prev) => ({
                                    ...prev,
                                    channelRebateRates: prev.channelRebateRates.map((r, i) =>
                                      i === idx ? { ...r, rebatePct: Math.max(0, Number(e.target.value) || 0) } : r
                                    ),
                                  }))
                                }
                                className="oa-input h-8 py-0 pl-2.5 pr-7 text-right text-xs font-semibold tabular-nums"
                              />
                              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                %
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="relative w-36">
                              <input
                                type="number"
                                min={0}
                                step="10"
                                value={tier.defaultTargetWan}
                                onChange={(e) =>
                                  setCrmRule((prev) => ({
                                    ...prev,
                                    channelRebateRates: prev.channelRebateRates.map((r, i) =>
                                      i === idx
                                        ? { ...r, defaultTargetWan: Math.max(0, Number(e.target.value) || 0) }
                                        : r
                                    ),
                                  }))
                                }
                                className="oa-input h-8 py-0 pl-2.5 pr-11 text-right text-xs font-semibold tabular-nums"
                              />
                              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                万元
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="relative w-32">
                              <input
                                type="number"
                                min={0}
                                step="5"
                                value={tier.creditDays}
                                onChange={(e) =>
                                  setCrmRule((prev) => ({
                                    ...prev,
                                    channelRebateRates: prev.channelRebateRates.map((r, i) =>
                                      i === idx ? { ...r, creditDays: Math.max(0, Number(e.target.value) || 0) } : r
                                    ),
                                  }))
                                }
                                className="oa-input h-8 py-0 pl-2.5 pr-7 text-right text-xs font-semibold tabular-nums"
                              />
                              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                天
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 text-right">
                            <Popconfirm
                              title={`删除「${tier.level}」返点档位？`}
                              okText="删除"
                              cancelText="取消"
                              okButtonProps={{ danger: true }}
                              disabled={crmRule.channelRebateRates.length <= 1}
                              onConfirm={() =>
                                setCrmRule((prev) => ({
                                  ...prev,
                                  channelRebateRates: prev.channelRebateRates.filter((_, i) => i !== idx),
                                }))
                              }
                            >
                              <button
                                type="button"
                                disabled={crmRule.channelRebateRates.length <= 1}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-25"
                                aria-label="删除等级"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </Popconfirm>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SurfaceCard>
            )}

            {section === 'sharing' && sharing && (
              <SurfaceCard
                title="双组织模式与主数据共享边界"
                icon={<Building2 className="h-3.5 w-3.5" />}
                tone="brand"
                badge={isSharingDirty ? '未保存' : '已生效'}
                badgeTone={isSharingDirty ? 'amber' : 'emerald'}
                extra={
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!isSharingDirty || savingSharing}
                      onClick={() => setSharing(savedSharing)}
                      className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-45"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      还原
                    </button>
                    <button
                      type="button"
                      disabled={savingSharing || (!isSharingDirty && !sharingFlash)}
                      aria-busy={savingSharing} onClick={() => void handleSaveSharing()}
                      className={`h-8 px-3.5 text-xs active:scale-[0.98] ${
                        sharingFlash
                          ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                          : 'oa-btn-brand disabled:opacity-50'
                      }`}
                    >
                      {savingSharing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : sharingFlash ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      <span>{sharingFlash ? '已保存' : '保存共享策略'}</span>
                    </button>
                  </div>
                }
              >
                <div className="divide-y divide-[#EDF2F7] text-xs">
                  <div className="flex items-center justify-between gap-4 pb-4">
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${STRIPE_TONE_CHIP.brand}`}
                      >
                        <Share2 className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="text-[13px] font-semibold text-slate-900">
                          启用总代 / 代理商双组织架构切换
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-slate-500">
                          拥有双组织兼岗的成员可在顶栏一键无感切换视角
                        </div>
                      </div>
                    </div>
                    <SpringSwitch
                      size="md"
                      checked={sharing.enableDualOrg}
                      onChange={(checked) =>
                        setSharing((prev) => (prev ? { ...prev, enableDualOrg: checked } : prev))
                      }
                      ariaLabel="启用双组织切换"
                    />
                  </div>

                  <div
                    className={`grid grid-cols-1 gap-4 py-4 transition-opacity sm:grid-cols-3 ${
                      sharing.enableDualOrg ? 'opacity-100' : 'pointer-events-none opacity-45'
                    }`}
                  >
                    <label className="block space-y-1.5">
                      <span className="block font-medium text-slate-600">总代组织显示名称</span>
                      <input
                        type="text"
                        value={sharing.distributorLabel}
                        onChange={(e) =>
                          setSharing((prev) =>
                            prev ? { ...prev, distributorLabel: e.target.value } : prev
                          )
                        }
                        className="oa-input h-9 py-0 text-xs font-medium"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="block font-medium text-slate-600">代理商组织显示名称</span>
                      <input
                        type="text"
                        value={sharing.resellerLabel}
                        onChange={(e) =>
                          setSharing((prev) =>
                            prev ? { ...prev, resellerLabel: e.target.value } : prev
                          )
                        }
                        className="oa-input h-9 py-0 text-xs font-medium"
                      />
                    </label>
                    <div className="space-y-1.5">
                      <span className="block font-medium text-slate-600">默认进入业务体系</span>
                      <div className="inline-flex h-9 w-full items-center rounded-[9px] border border-[#DCE3EE] bg-[#F3F6FA] p-1">
                        {(
                          [
                            ['distributor', sharing.distributorLabel || '总代业务体系'],
                            ['reseller', sharing.resellerLabel || '代理商业务体系'],
                          ] as Array<[OrgMode, string]>
                        ).map(([mode, label]) => {
                          const active = sharing.defaultOrgMode === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              onClick={() =>
                                setSharing((prev) => (prev ? { ...prev, defaultOrgMode: mode } : prev))
                              }
                              className={`relative flex-1 truncate rounded-[6px] px-2.5 py-1 text-xs transition ${
                                active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="channel-sharing-default-org"
                                  transition={{ type: 'spring', stiffness: 520, damping: 36 }}
                                  className="absolute inset-0 rounded-[6px] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.08)]"
                                />
                              )}
                              <span className="relative z-10">{label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`divide-y divide-[#EDF2F7] pt-1 transition-opacity ${
                      sharing.enableDualOrg ? 'opacity-100' : 'pointer-events-none opacity-45'
                    }`}
                  >
                    {SHARING_ITEMS.map((item) => {
                      const Icon = item.icon;
                      return (
                        <div
                          key={item.key}
                          className="flex items-center justify-between gap-4 py-3.5 last:pb-0.5"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${STRIPE_TONE_CHIP[item.tone]}`}
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900">{item.label}</div>
                              <div className="mt-0.5 text-[11.5px] text-slate-500">{item.detail}</div>
                            </div>
                          </div>
                          <SpringSwitch
                            checked={sharing[item.key]}
                            onChange={(checked) =>
                              setSharing((prev) => (prev ? { ...prev, [item.key]: checked } : prev))
                            }
                            ariaLabel={item.label}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </SurfaceCard>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
