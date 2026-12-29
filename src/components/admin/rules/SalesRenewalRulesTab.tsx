import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Check,
  ChevronRight,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  TrendingUp,
  X,
} from 'lucide-react';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import { MetricBand, MetricTile, SurfaceCard } from '@/components/ui/StripeKit';
import { IS_DMP } from '@/config/productLine';
import {
  DEFAULT_SALES_RENEWAL_OPS_RULE_SET,
  getRuleSet,
  saveRuleSet,
  type SalesRenewalOpsRuleSet,
} from '@/services/api/businessRules.api';
import { useOAStore } from '@/store/OAStoreContext';

const WEIGHT_POOL_META = [
  { key: 'mustWin', label: '必签池', accent: '#0F8A5F', track: 'bg-[#0F8A5F]', chip: 'text-[#0F8A5F] bg-emerald-50 border-emerald-200/80' },
  { key: 'controllable', label: '可控池', accent: '#2356D8', track: 'bg-[#2356D8]', chip: 'text-[#1D46B8] bg-[#EEF3FF] border-[#C7D8FE]' },
  { key: 'participate', label: '参与池', accent: '#D97706', track: 'bg-[#D97706]', chip: 'text-[#B45309] bg-amber-50 border-amber-200/80' },
  { key: 'lead', label: '线索池', accent: '#64748B', track: 'bg-slate-400', chip: 'text-slate-600 bg-slate-100 border-slate-200' },
] as const;

interface InlineTagRowProps {
  label: string;
  items: string[];
  placeholder: string;
  onAdd: (val: string) => void;
  onRemove: (val: string) => void;
}

const InlineTagRow: React.FC<InlineTagRowProps> = ({
  label,
  items,
  placeholder,
  onAdd,
  onRemove,
}) => {
  const [draft, setDraft] = useState('');
  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onAdd(trimmed);
    setDraft('');
  };
  return (
    <div className="grid grid-cols-1 gap-2 py-3.5 sm:grid-cols-[144px_1fr] sm:items-start sm:gap-4">
      <div className="pt-1.5 text-xs font-medium text-slate-600">{label}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((item) => (
          <span
            key={item}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#DCE4F0] bg-[#FAFBFD] px-2.5 text-xs font-medium text-slate-700 transition hover:border-[#BFD5FE] hover:bg-[#F5F8FF]"
          >
            <span>{item}</span>
            {items.length > 1 && (
              <button
                type="button"
                onClick={() => onRemove(item)}
                className="rounded text-slate-400 transition hover:text-rose-600"
                aria-label={`移除 ${item}`}
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </span>
        ))}
        <div className="inline-flex items-center gap-1">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={placeholder}
            className="h-7 w-28 rounded-lg border border-dashed border-[#CBD5E1] bg-white px-2.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:w-36 focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/12"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            aria-label="添加选项" onClick={submit}
            className="oa-btn-ghost h-7 px-2 text-xs active:scale-[0.98] disabled:opacity-40"
          >
            <Plus className="h-3 w-3" />
            添加
          </button>
        </div>
      </div>
    </div>
  );
};

export const SalesRenewalRulesTab: React.FC<{
  onDraftState?: (dirty: boolean, saving: boolean) => void;
}> = ({ onDraftState }) => {
  const { pushToast } = useOAStore();
  const navigate = useNavigate();
  const [rule, setRule] = useState<SalesRenewalOpsRuleSet>(DEFAULT_SALES_RENEWAL_OPS_RULE_SET);
  const [savedSnap, setSavedSnap] = useState<SalesRenewalOpsRuleSet>(DEFAULT_SALES_RENEWAL_OPS_RULE_SET);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const [loadFailed, setLoadFailed] = useState(false);
  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getRuleSet<SalesRenewalOpsRuleSet>(
        'sales_renewal_ops',
        DEFAULT_SALES_RENEWAL_OPS_RULE_SET
      );
      setRule(data);
      setSavedSnap(data);
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      pushToast(err instanceof Error ? err.message : '加载规则失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const isDirty = useMemo(
    () => JSON.stringify(rule) !== JSON.stringify(savedSnap),
    [rule, savedSnap]
  );

  React.useEffect(() => {
    onDraftState?.(isDirty, saving);
  }, [onDraftState, isDirty, saving]);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const saved = await saveRuleSet<SalesRenewalOpsRuleSet>('sales_renewal_ops', rule);
      setRule(saved);
      setSavedSnap(saved);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1800);
      pushToast(IS_DMP ? '商机、续费与借测规则已保存' : '商机与续费规则已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const addTag = (
    field: 'projectBizModes' | 'projectSourceModes' | 'renewalLostReasons',
    val: string
  ) => {
    setRule((prev) => (prev[field].includes(val) ? prev : { ...prev, [field]: [...prev[field], val] }));
  };

  const removeTag = (
    field: 'projectBizModes' | 'projectSourceModes' | 'renewalLostReasons',
    val: string
  ) => {
    setRule((prev) =>
      prev[field].length <= 1 ? prev : { ...prev, [field]: prev[field].filter((x) => x !== val) }
    );
  };

  if (loadFailed && !loading) {
    return (
      <div role="alert" className="flex flex-col items-center gap-4 py-14 text-sm text-slate-600">
        商机与续费规则加载失败
        <button type="button" className="oa-btn-ghost h-8 px-3 text-xs" onClick={() => void loadRules()}>重新加载</button>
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
        <span className="oa-skeleton block h-64 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <MetricBand
        cols={IS_DMP ? 4 : 3}
        className={IS_DMP ? '[&>div>div]:!grid-cols-2 lg:[&>div>div]:!grid-cols-4' : undefined}
      >
        <MetricTile
          label="必签 / 可控 / 参与权重"
          value={`${rule.weightedPoolWeights.mustWin}/${rule.weightedPoolWeights.controllable}/${rule.weightedPoolWeights.participate}`}
          unit="%"
          meta={`线索 ${rule.weightedPoolWeights.lead}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="续费自动清单邮件"
          value={rule.renewalAutoMailEnabled ? `${rule.renewalAutoMailLeadDays}` : '手动'}
          unit={rule.renewalAutoMailEnabled ? '天前' : undefined}
          meta={rule.renewalAutoMailEnabled ? '自动触发' : '按需发送'}
          icon={<RefreshCw className="h-3.5 w-3.5" />}
          tone={rule.renewalAutoMailEnabled ? 'emerald' : 'slate'}
        />
        <MetricTile
          label="商机 / 续费未更新预警"
          value={`${rule.projectStaleWarnDays} / ${rule.renewalStaleWarnDays}`}
          unit="天"
          icon={<Bell className="h-3.5 w-3.5" />}
          tone="amber"
        />
        {IS_DMP && (
          <MetricTile
            label="默认借测周期"
            value={rule.loanDefaultDays}
            unit="天"
            meta={`押金 ${rule.loanDefaultDepositPct}%`}
            icon={<FlaskConical className="h-3.5 w-3.5" />}
            tone="teal"
          />
        )}
      </MetricBand>

      <div className="space-y-4 px-3 sm:px-4 lg:px-6">
        {/* 1. 商机加权保有量与预测规则 */}
        <SurfaceCard
          title="销售商机加权保有量与预测规则"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="brand"
          badge={isDirty ? '未保存' : '已生效'}
          badgeTone={isDirty ? 'amber' : 'emerald'}
          extra={
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!isDirty || saving}
                onClick={() => setRule(savedSnap)}
                className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                还原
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
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : savedFlash ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{savedFlash ? '已保存' : '保存全部规则'}</span>
              </button>
            </div>
          }
        >
          <div className="divide-y divide-[#EDF2F7] text-xs">
            {/* 四档加权系数滑块 + 精确数字 */}
            <div className="pb-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-semibold text-slate-800">加权保有量系数</span>
                <span className="text-[11px] tabular-nums text-slate-400">0% – 100%</span>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {WEIGHT_POOL_META.map((pool) => {
                  const val = rule.weightedPoolWeights[pool.key];
                  return (
                    <div key={pool.key} className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${pool.chip}`}
                        >
                          {pool.label}
                        </span>
                        <div className="relative w-20">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={val}
                            onChange={(e) => {
                              const next = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                              setRule((prev) => ({
                                ...prev,
                                weightedPoolWeights: { ...prev.weightedPoolWeights, [pool.key]: next },
                              }));
                            }}
                            className="oa-input h-8 py-0 pl-2 pr-6 text-right text-xs font-semibold tabular-nums"
                          />
                          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            %
                          </span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={val}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          setRule((prev) => ({
                            ...prev,
                            weightedPoolWeights: { ...prev.weightedPoolWeights, [pool.key]: next },
                          }));
                        }}
                        style={{ accentColor: pool.accent }}
                        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[#E2E8F0]"
                        aria-label={`${pool.label}加权比例`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <InlineTagRow
              label="商机业务类型"
              items={rule.projectBizModes}
              placeholder="新增业务类型"
              onAdd={(v) => addTag('projectBizModes', v)}
              onRemove={(v) => removeTag('projectBizModes', v)}
            />

            <InlineTagRow
              label="商机来源模式"
              items={rule.projectSourceModes}
              placeholder="新增来源模式"
              onAdd={(v) => addTag('projectSourceModes', v)}
              onRemove={(v) => removeTag('projectSourceModes', v)}
            />

            <div className="grid grid-cols-1 gap-5 pt-4 sm:grid-cols-2">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-600">商机超期未跟进预警天数</span>
                <div className="relative max-w-[200px]">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={rule.projectStaleWarnDays}
                    onChange={(e) =>
                      setRule((prev) => ({
                        ...prev,
                        projectStaleWarnDays: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="oa-input h-9 py-0 pr-9 text-sm font-semibold tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                    天
                  </span>
                </div>
              </label>

              <div className="flex flex-col justify-between space-y-1.5">
                <span className="text-xs font-medium text-slate-600">商机催办自动计次与提醒</span>
                <div className="flex h-9 items-center justify-between border-b border-[#EDF2F7] pb-1">
                  <span className="text-xs font-semibold text-slate-800">
                    {rule.enableUrgeNotify ? '催办即时提醒负责人并累计次数' : '仅记录催办日志'}
                  </span>
                  <SpringSwitch
                    checked={rule.enableUrgeNotify}
                    onChange={(checked) => setRule((prev) => ({ ...prev, enableUrgeNotify: checked }))}
                    ariaLabel="商机催办自动计次与提醒"
                  />
                </div>
              </div>
            </div>
          </div>
        </SurfaceCard>

        {/* 2. 过期续费（服务营销）自动化规则 */}
        <SurfaceCard
          title={IS_DMP ? '代理商过期续费（服务营销）自动化规则' : '存量维保续费自动化规则'}
          icon={<RefreshCw className="h-3.5 w-3.5" />}
          tone="emerald"
        >
          <div className="divide-y divide-[#EDF2F7] text-xs">
            <div className="grid grid-cols-1 gap-5 pb-4 sm:grid-cols-3">
              <div className="flex flex-col justify-between space-y-1.5">
                <span className="text-xs font-medium text-slate-600">自动推送到期产品清单邮件</span>
                <div className="flex h-9 items-center justify-between border-b border-[#EDF2F7] pb-1">
                  <span className="text-xs font-semibold text-slate-800">
                    {rule.renewalAutoMailEnabled ? '到期前自动推送并计入覆盖' : '手动点击推送'}
                  </span>
                  <SpringSwitch
                    checked={rule.renewalAutoMailEnabled}
                    onChange={(checked) =>
                      setRule((prev) => ({ ...prev, renewalAutoMailEnabled: checked }))
                    }
                    ariaLabel="自动推送到期产品清单邮件"
                  />
                </div>
              </div>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-600">清单邮件提前触发天数</span>
                <div className="relative">
                  <input
                    type="number"
                    min={7}
                    max={365}
                    value={rule.renewalAutoMailLeadDays}
                    onChange={(e) =>
                      setRule((prev) => ({
                        ...prev,
                        renewalAutoMailLeadDays: Math.max(7, Number(e.target.value) || 30),
                      }))
                    }
                    className="oa-input h-9 py-0 pr-9 text-sm font-semibold tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                    天
                  </span>
                </div>
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-600">续费超期未更新标红</span>
                <div className="relative">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={rule.renewalStaleWarnDays}
                    onChange={(e) =>
                      setRule((prev) => ({
                        ...prev,
                        renewalStaleWarnDays: Math.max(1, Number(e.target.value) || 7),
                      }))
                    }
                    className="oa-input h-9 py-0 pr-9 text-sm font-semibold tabular-nums"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                    天
                  </span>
                </div>
              </label>
            </div>

            {/* 4 阶段自动推进比例连轨 */}
            <div className="py-4">
              <div className="mb-3 font-semibold text-slate-800">4 阶段自动推进进度配比</div>
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['coverage', '01', '商机覆盖', 'border-[#C7D8FE] bg-[#F5F8FF] text-[#1D46B8]'],
                    ['quote', '02', '项目报价', 'border-cyan-200 bg-cyan-50/60 text-[#0E7490]'],
                    ['signed', '03', '合同签约', 'border-emerald-200 bg-emerald-50/70 text-[#0F8A5F]'],
                  ] as const
                ).map(([key, idx, label, pillCls]) => (
                  <React.Fragment key={key}>
                    <div
                      className={`inline-flex items-center gap-2.5 rounded-xl border px-3 py-2 ${pillCls}`}
                    >
                      <span className="font-mono text-[10.5px] font-bold opacity-75">{idx}</span>
                      <span className="font-semibold">{label}</span>
                      <div className="relative w-16">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={rule.renewalStagePcts[key]}
                          onChange={(e) =>
                            setRule((prev) => ({
                              ...prev,
                              renewalStagePcts: {
                                ...prev.renewalStagePcts,
                                [key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                              },
                            }))
                          }
                          className="h-7 w-full rounded-md border border-white/80 bg-white pl-2 pr-5 text-right text-xs font-bold tabular-nums text-slate-900 shadow-xs outline-none focus:border-[#2356D8]"
                        />
                        <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[10.5px] text-slate-400">
                          %
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                  </React.Fragment>
                ))}
                <div className="inline-flex items-center gap-2 rounded-xl border border-rose-200/80 bg-rose-50/60 px-3 py-2 text-[#BE123C]">
                  <span className="font-mono text-[10.5px] font-bold opacity-75">04</span>
                  <span className="font-semibold">输单归档</span>
                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-rose-600">
                    0%
                  </span>
                </div>
              </div>
            </div>

            <InlineTagRow
              label="续费输单原因"
              items={rule.renewalLostReasons}
              placeholder="新增输单原因"
              onAdd={(v) => addTag('renewalLostReasons', v)}
              onRemove={(v) => removeTag('renewalLostReasons', v)}
            />
          </div>
        </SurfaceCard>

        {/* 3. 项目借测与技术测试工单 7 阶段规则（DMP 专属） */}
        {IS_DMP && (
          <SurfaceCard
            title="项目借测与技术测试工单规则"
            icon={<FlaskConical className="h-3.5 w-3.5" />}
            tone="teal"
            extra={
              <button
                type="button"
                onClick={() => navigate('/admin/system/workflow-studio?code=wf_project_loan')}
                className="oa-btn-ghost h-8 px-2.5 text-xs text-[#2356D8] active:scale-[0.98]"
              >
                配置借测审批流
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            }
          >
            <div className="divide-y divide-[#EDF2F7] text-xs">
              <div className="grid grid-cols-1 gap-5 pb-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">默认借测期限</span>
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={rule.loanDefaultDays}
                      onChange={(e) =>
                        setRule((prev) => ({
                          ...prev,
                          loanDefaultDays: Math.max(1, Number(e.target.value) || 30),
                        }))
                      }
                      className="oa-input h-9 py-0 pr-9 text-sm font-semibold tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      天
                    </span>
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">到期提前提醒</span>
                  <div className="relative">
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={rule.loanOverdueWarnDays}
                      onChange={(e) =>
                        setRule((prev) => ({
                          ...prev,
                          loanOverdueWarnDays: Math.max(1, Number(e.target.value) || 7),
                        }))
                      }
                      className="oa-input h-9 py-0 pr-9 text-sm font-semibold tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      天
                    </span>
                  </div>
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">默认押金比例</span>
                  <div className="relative">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={rule.loanDefaultDepositPct}
                      onChange={(e) =>
                        setRule((prev) => ({
                          ...prev,
                          loanDefaultDepositPct: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        }))
                      }
                      className="oa-input h-9 py-0 pr-8 text-sm font-semibold tabular-nums"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      %
                    </span>
                  </div>
                </label>

                <div className="flex flex-col justify-between space-y-1.5">
                  <span className="text-xs font-medium text-slate-600">借测强制售前审批</span>
                  <div className="flex h-9 items-center justify-between border-b border-[#EDF2F7] pb-1">
                    <span className="text-xs font-semibold text-slate-800">
                      {rule.loanRequirePresalesApproval ? '须售前确认' : '仅主管审批'}
                    </span>
                    <SpringSwitch
                      checked={rule.loanRequirePresalesApproval}
                      onChange={(checked) =>
                        setRule((prev) => ({ ...prev, loanRequirePresalesApproval: checked }))
                      }
                      ariaLabel="借测强制售前审批"
                    />
                  </div>
                </div>
              </div>

              <div className="pt-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-semibold text-slate-800">技术测试工单 7 阶段与超时阈值</span>
                  <span className="text-[11px] tabular-nums text-slate-400">
                    共 {rule.testWorkorderStages.length} 阶段
                  </span>
                </div>
                <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                  {rule.testWorkorderStages.map((stage, idx) => (
                    <div
                      key={stage.code}
                      className="flex flex-wrap items-center gap-3 py-2.5 transition-colors hover:bg-[#FAFBFD] sm:flex-nowrap"
                    >
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#C7D8FE] bg-[#EEF3FF] font-mono text-[11px] font-bold tabular-nums text-[#2356D8]">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        value={stage.label}
                        onChange={(e) =>
                          setRule((prev) => ({
                            ...prev,
                            testWorkorderStages: prev.testWorkorderStages.map((s, i) =>
                              i === idx ? { ...s, label: e.target.value } : s
                            ),
                          }))
                        }
                        className="oa-input h-8 max-w-xs flex-1 py-0 text-xs font-medium"
                      />
                      <span className="hidden font-mono text-[11px] text-slate-400 md:inline">
                        {stage.code}
                      </span>
                      <div className="ml-auto flex items-center gap-2">
                        <span className="text-[11px] text-slate-500">超时预警</span>
                        <div className="relative w-20">
                          <input
                            type="number"
                            min={0}
                            max={60}
                            value={stage.slaDays}
                            onChange={(e) =>
                              setRule((prev) => ({
                                ...prev,
                                testWorkorderStages: prev.testWorkorderStages.map((s, i) =>
                                  i === idx ? { ...s, slaDays: Math.max(0, Number(e.target.value) || 0) } : s
                                ),
                              }))
                            }
                            className="oa-input h-8 py-0 pl-2 pr-6 text-right text-xs font-semibold tabular-nums"
                          />
                          <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            天
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </SurfaceCard>
        )}
      </div>
    </div>
  );
};
