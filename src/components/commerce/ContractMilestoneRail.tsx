import React, { useEffect, useMemo, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Banknote,
  CalendarClock,
  Check,
  CheckCircle2,
  Edit3,
  FileText,
  Loader2,
  Play,
  Plus,
  Save,
  Scale,
  Trash2,
} from 'lucide-react';
import { MoneyInput } from '@/components/ui/OverlayFormKit';
import {
  buildMilestonePresetItems,
  diffDaysFromToday,
  getContractMilestones,
  manualTriggerMilestone,
  MILESTONE_PRESETS,
  MILESTONE_TRIGGER_LABELS,
  saveContractMilestones,
  splitAmountByRatiosCents,
  type ContractMilestoneItem,
  type MilestonePresetKey,
  type MilestoneTriggerEvent,
  type SaveMilestoneItemInput,
} from '@/services/api/commerceUpgrade.api';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface ContractMilestoneRailProps {
  contractId: string;
  contractTotalAmount: number;
  receivedAmount: number;
  contractDate?: string;
  paymentTermDays?: number;
  deliveryEnabled: boolean;
  approved: boolean;
  reloadToken?: number;
  onPrefillReceipt: (amount: number, stageName: string) => void;
  onPrefillInvoice: (amount: number, stageName: string) => void;
  onToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

const TRIGGER_OPTIONS: MilestoneTriggerEvent[] = [
  'on_sign',
  'on_full_outbound',
  'on_pmp_initial',
  'on_pmp_final',
  'on_warranty_end',
];

const fmt = (v: number) =>
  `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const ContractMilestoneRail: React.FC<ContractMilestoneRailProps> = ({
  contractId,
  contractTotalAmount,
  receivedAmount,
  contractDate,
  paymentTermDays,
  deliveryEnabled,
  approved,
  reloadToken = 0,
  onPrefillReceipt,
  onPrefillInvoice,
  onToast,
}) => {
  const [milestones, setMilestones] = useState<ContractMilestoneItem[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<SaveMilestoneItemInput[]>([]);
  const [saving, setSaving] = useState(false);
  const [activePreset, setActivePreset] = useState<MilestonePresetKey | null>(null);
  const [triggeringSeq, setTriggeringSeq] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoadFailed(false);
    setLoading(true);
    void getContractMilestones(
      contractId,
      { totalAmount: contractTotalAmount, receivedAmount, contractDate, paymentTermDays },
      controller.signal
    )
      .then((res) => {
        if (!controller.signal.aborted) setMilestones(res.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) { setMilestones([]); setLoadFailed(true); }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [contractId, contractTotalAmount, receivedAmount, contractDate, paymentTermDays, reloadToken, retry]);

  const settledCount = useMemo(
    () => milestones.filter((m) => m.status === 'settled').length,
    [milestones]
  );

  const overdueCount = useMemo(
    () =>
      milestones.filter((m) => {
        if (m.status === 'settled') return false;
        const diff = diffDaysFromToday(m.dueDate);
        return m.status === 'overdue' || (m.status === 'triggered_due' && diff !== null && diff < 0);
      }).length,
    [milestones]
  );

  const applyPreset = async (presetKey: MilestonePresetKey) => {
    const nextDrafts = buildMilestonePresetItems(presetKey, contractTotalAmount, paymentTermDays);
    setActivePreset(presetKey);
    if (editing) {
      setDrafts(nextDrafts);
      return;
    }
    setSaving(true);
    try {
      const res = await saveContractMilestones(contractId, nextDrafts, {
        receivedAmount,
        contractDate,
      });
      setMilestones(res.data);
      const label = MILESTONE_PRESETS.find((p) => p.key === presetKey)?.label || '';
      onToast(`已套用「${label}」收款节点`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存收款节点失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const startEditing = () => {
    setDrafts(
      milestones.length > 0
        ? milestones.map((m, idx) => ({
            seqNo: idx + 1,
            stageName: m.stageName,
            ratioPct: m.ratioPct,
            plannedAmount: m.plannedAmount,
            triggerEvent: m.triggerEvent,
            graceDays: m.graceDays,
          }))
        : buildMilestonePresetItems('split_3_4_2_1', contractTotalAmount, paymentTermDays)
    );
    setEditing(true);
  };

  const draftRatioSum = useMemo(
    () => Math.round(drafts.reduce((s, d) => s + (Number(d.ratioPct) || 0), 0) * 100) / 100,
    [drafts]
  );
  const draftAmountSum = useMemo(
    () => Math.round(drafts.reduce((s, d) => s + (Number(d.plannedAmount) || 0), 0) * 100) / 100,
    [drafts]
  );
  const ratioDiff = Math.round((100 - draftRatioSum) * 100) / 100;
  const amountDiff = Math.round((contractTotalAmount - draftAmountSum) * 100) / 100;
  const ratioOk = Math.abs(ratioDiff) < 0.01;
  const amountOk = Math.abs(amountDiff) < 0.01;
  const draftValid = drafts.length > 0 && ratioOk && amountOk;

  const updateDraftRatio = (idx: number, ratioPct: number) => {
    setActivePreset(null);
    setDrafts((prev) => {
      const next = prev.map((d, i) => (i === idx ? { ...d, ratioPct } : d));
      const amounts = splitAmountByRatiosCents(
        contractTotalAmount,
        next.map((d) => Number(d.ratioPct) || 0)
      );
      return next.map((d, i) => ({ ...d, plannedAmount: amounts[i] ?? 0 }));
    });
  };

  const updateDraftField = (idx: number, patch: Partial<SaveMilestoneItemInput>) => {
    setActivePreset(null);
    setDrafts((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));
  };

  const balanceLastStage = () => {
    if (drafts.length === 0) return;
    setDrafts((prev) => {
      const lastIdx = prev.length - 1;
      const otherRatio = prev
        .slice(0, lastIdx)
        .reduce((s, d) => s + (Number(d.ratioPct) || 0), 0);
      const nextLastRatio = Math.max(0, Math.round((100 - otherRatio) * 100) / 100);
      const next = prev.map((d, i) => (i === lastIdx ? { ...d, ratioPct: nextLastRatio } : d));
      const amounts = splitAmountByRatiosCents(
        contractTotalAmount,
        next.map((d) => Number(d.ratioPct) || 0)
      );
      return next.map((d, i) => ({ ...d, plannedAmount: amounts[i] ?? 0 }));
    });
  };

  const handleSaveDrafts = async () => {
    if (!draftValid || saving) return;
    setSaving(true);
    try {
      const res = await saveContractMilestones(
        contractId,
        drafts.map((d, i) => ({ ...d, seqNo: i + 1 })),
        { receivedAmount, contractDate }
      );
      setMilestones(res.data);
      setEditing(false);
      onToast('分期收款计划已保存', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存收款计划失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleManualTrigger = async (seqNo: number) => {
    setTriggeringSeq(seqNo);
    try {
      const res = await manualTriggerMilestone(contractId, seqNo, {
        totalAmount: contractTotalAmount,
        receivedAmount,
        contractDate,
      });
      setMilestones((prev) => prev.map((m) => (m.seqNo === seqNo ? res.data : m)));
      onToast('已确认达标并开始起算账期', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '确认达标失败', 'error');
    } finally {
      setTriggeringSeq(null);
    }
  };

  const getNodeMeta = (m: ContractMilestoneItem) => {
    if (m.status === 'settled') {
      return {
        kind: 'settled' as const,
        pill: (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/90">
            <CheckCircle2 className="h-3 w-3" />
            已收齐
          </span>
        ),
      };
    }
    const diff = diffDaysFromToday(m.dueDate);
    if (m.status === 'overdue' || (m.status === 'triggered_due' && diff !== null && diff < 0)) {
      return {
        kind: 'overdue' as const,
        pill: (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-rose-200">
            <AlertCircle className="h-3 w-3" />
            超期 {diff !== null ? Math.abs(diff) : 1} 天
          </span>
        ),
      };
    }
    if (m.status === 'triggered_due') {
      return {
        kind: 'due' as const,
        pill: (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#B45309] ring-1 ring-amber-200">
            <CalendarClock className="h-3 w-3" />
            {diff !== null ? (diff === 0 ? '今日到期' : `剩 ${diff} 天`) : '已达标待收'}
          </span>
        ),
      };
    }
    return {
      kind: 'pending' as const,
      pill: (
        <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-500">
          待触发
        </span>
      ),
    };
  };

  return (
    <div className="space-y-3 border-b border-[#EDF2F7] pb-4">
      {/* 顶栏：标题汇总 + 预设切换 + 自定义按钮 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
            <CalendarClock className="h-4 w-4 text-[#2356D8]" />
            <span>分期收款里程碑</span>
          </span>
          {!loading && milestones.length > 0 && (
            <span className="rounded-md bg-[#F3F6FA] px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-slate-600">
              已收齐 {settledCount}/{milestones.length} 期
            </span>
          )}
          {overdueCount > 0 && (
            <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-rose-200/80">
              {overdueCount} 期超期
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {MILESTONE_PRESETS.map((p) => {
            const isPicked = activePreset === p.key;
            return (
              <button
                key={p.key}
                type="button"
                disabled={saving}
                aria-pressed={isPicked}
                onClick={() => applyPreset(p.key)}
                className={`min-h-8 rounded-lg px-2.5 py-1 text-[11px] font-medium transition active:scale-[0.98] ${
                  isPicked
                    ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                    : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
          <button
            type="button"
            aria-expanded={editing}
            disabled={saving}
            onClick={() => (editing ? setEditing(false) : startEditing())}
            className={`inline-flex items-center gap-1 min-h-8 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition active:scale-[0.98] ${
              editing
                ? 'bg-slate-200/80 text-slate-700 hover:bg-slate-200'
                : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#DCE7FE]'
            }`}
          >
            {!editing && <Edit3 className="h-3 w-3" />}
            <span>{editing ? '取消编辑' : '自定义'}</span>
          </button>
        </div>
      </div>

      {/* 主体：编辑模式 / 骨架加载态 / 金融时间轴进度轨 */}
      <AnimatePresence mode="wait">
        {editing ? (
          <motion.div
            key="edit"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="space-y-3"
          >
            {/* 实时比例与总额校验进度条 */}
            <div className="rounded-lg bg-[#F8FAFD] px-3 py-2.5 ring-1 ring-[#E2E8F0]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] tabular-nums">
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`font-semibold ${
                      ratioOk ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                    }`}
                  >
                    比例合计 {draftRatioSum}%
                    {!ratioOk && `（${ratioDiff > 0 ? `缺 ${ratioDiff}%` : `超 ${Math.abs(ratioDiff)}%`}）`}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span
                    className={`font-semibold ${
                      amountOk ? 'text-[#0F8A5F]' : 'text-[#DC2626]'
                    }`}
                  >
                    计划合计 {fmt(draftAmountSum)}
                    {!amountOk && `（差额 ${fmt(amountDiff)}）`}
                  </span>
                </div>
                {(!ratioOk || !amountOk) && drafts.length > 0 && (
                  <button
                    type="button"
                    onClick={balanceLastStage}
                    className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#EEF3FF] active:scale-[0.98]"
                  >
                    <Scale className="h-3 w-3" />
                    配平末期
                  </button>
                )}
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                <motion.div
                  initial={false}
                  animate={{ width: `${Math.min(100, Math.max(0, draftRatioSum))}%` }}
                  transition={{ duration: 0.22, ease: EASE_OUT }}
                  className={`h-full rounded-full ${
                    draftValid
                      ? 'bg-[#0F8A5F]'
                      : draftRatioSum > 100
                      ? 'bg-[#DC2626]'
                      : 'bg-[#D97706]'
                  }`}
                />
              </div>
            </div>

              <div role="region" aria-label="分期收款计划" tabIndex={0} className="overflow-x-auto rounded-lg border border-[#E2E8F0] bg-white focus-visible:outline-[#2356D8]">
                <table className="oa-table w-full min-w-[580px] text-left text-xs">
                  <thead>
                    <tr>
                      <th className="w-8 py-2 pl-2.5 pr-1 text-center">期</th>
                      <th className="py-2 pr-2">期次名称</th>
                      <th className="w-24 px-2 py-2 text-right">比例</th>
                      <th className="w-36 px-2 py-2 text-right">计划金额</th>
                      <th className="w-40 px-2 py-2">触发节点</th>
                      <th className="w-24 px-2 py-2 text-right">宽限期</th>
                      <th className="w-9 py-2 pr-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF2F7]">
                    {drafts.map((d, idx) => (
                      <tr key={idx} className="group/row transition-colors hover:bg-[#F8FAFF]/75">
                        <td className="py-1.5 pl-2.5 pr-1 text-center font-mono text-[11px] font-semibold text-slate-400 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            aria-label={`第 ${idx + 1} 期名称`}
                            value={d.stageName}
                            onChange={(e) => updateDraftField(idx, { stageName: e.target.value })}
                            placeholder="期次名称"
                            className="oa-cell-input h-7 font-medium text-slate-900"
                          />
                        </td>
                        <td className="border-r border-[#F1F5F9] px-2 py-1.5">
                          <MoneyInput
                            ariaLabel={`第 ${idx + 1} 期收款比例`}
                            surface="cell"
                            prefix=""
                            suffix="%"
                            step="1"
                            min={0}
                            max={100}
                            value={d.ratioPct}
                            onChange={(raw) => updateDraftRatio(idx, Number(raw) || 0)}
                          />
                        </td>
                        <td className="py-1.5 pl-2.5 pr-1.5">
                          <MoneyInput
                            ariaLabel={`第 ${idx + 1} 期计划金额`}
                            surface="cell"
                            value={d.plannedAmount}
                            onChange={(raw) =>
                              updateDraftField(idx, { plannedAmount: Number(raw) || 0 })
                            }
                            inputClassName="font-semibold"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <Select
                            aria-label={`第 ${idx + 1} 期触发节点`}
                            size="small"
                            popupMatchSelectWidth={false}
                            value={d.triggerEvent}
                            onChange={(val) =>
                              updateDraftField(idx, {
                                triggerEvent: val as MilestoneTriggerEvent,
                              })
                            }
                            className="oa-antd-select-xs oa-antd-select-ghost w-full"
                            styles={{ popup: { root: { minWidth: 168 } } }}
                            options={TRIGGER_OPTIONS.map((ev) => ({
                              value: ev,
                              label: MILESTONE_TRIGGER_LABELS[ev],
                            }))}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <MoneyInput
                            ariaLabel={`第 ${idx + 1} 期宽限天数`}
                            surface="cell"
                            prefix=""
                            suffix="天"
                            step="1"
                            min={0}
                            value={d.graceDays}
                            onChange={(raw) =>
                              updateDraftField(idx, {
                                graceDays: Math.max(0, Number(raw) || 0),
                              })
                            }
                          />
                        </td>
                        <td className="py-1.5 pr-2 text-right">
                          {drafts.length > 1 && (
                            <button
                              type="button"
                              aria-label={`删除第 ${idx + 1} 期`}
                              onClick={() => setDrafts((p) => p.filter((_, i) => i !== idx))}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 opacity-65 transition hover:bg-rose-50 hover:text-[#DC2626] group-hover/row:opacity-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11.5px]">
              <button
                type="button"
                onClick={() =>
                  setDrafts((p) => [
                    ...p,
                    {
                      seqNo: p.length + 1,
                      stageName: `第 ${p.length + 1} 期款`,
                      ratioPct: 0,
                      plannedAmount: 0,
                      triggerEvent: 'on_pmp_final',
                      graceDays: 15,
                    },
                  ])
                }
                className="inline-flex items-center gap-1 font-semibold text-[#2356D8] hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新增一期</span>
              </button>
              <button
                type="button"
                disabled={!draftValid || saving}
                onClick={handleSaveDrafts}
                className="oa-btn-brand h-8 px-3.5 text-xs active:scale-[0.98]"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>{saving ? '保存中' : '保存节点'}</span>
              </button>
            </div>
          </motion.div>
        ) : loading ? (
          <motion.div
            key="skeleton"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            aria-busy="true"
            aria-label="正在加载收款里程碑"
            className="space-y-3 py-1 pl-1"
          >
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="flex items-start gap-3">
                <span className="oa-skeleton mt-0.5 h-6 w-6 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2 pb-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="oa-skeleton h-3.5 w-24 rounded" />
                      <span className="oa-skeleton h-4 w-16 rounded-full" />
                    </div>
                    <span className="oa-skeleton hidden h-6 w-28 rounded-md sm:block" />
                  </div>
                  <span className="oa-skeleton block h-3 w-3/4 rounded" />
                  <span className="oa-skeleton block h-1.5 w-48 rounded-full" />
                </div>
              </div>
            ))}
          </motion.div>
        ) : loadFailed ? (
          <motion.div key="error" role="alert" className="flex items-center justify-between gap-2 py-3 text-xs text-[#B45309]">
            收款计划加载失败
            <button type="button" onClick={() => setRetry((n) => n + 1)} className="oa-btn-subtle min-h-8">重试</button>
          </motion.div>
        ) : milestones.length === 0 ? (
          <motion.div
            key="empty"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="flex flex-col items-center justify-center gap-2 py-6 text-center text-xs text-slate-400"
          >
            <CalendarClock className="h-5 w-5 text-slate-300" />
            <span>尚未设置分期收款计划</span>
            <button aria-busy={saving}
              type="button"
              disabled={saving}
              onClick={() => applyPreset('split_3_4_2_1')}
              className="oa-btn-subtle mt-1 h-7 px-3 text-[11.5px]"
            >
              {saving ? '保存中' : '套用 3-4-2-1 集成四期'}
            </button>
          </motion.div>
        ) : (
          <motion.ol
            key="rail"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="relative space-y-0"
          >
            {milestones.map((m, idx) => {
              const remaining = Math.max(
                0,
                Math.round((m.plannedAmount - m.verifiedAmount) * 100) / 100
              );
              const pct =
                m.plannedAmount > 0
                  ? Math.min(100, Math.round((m.verifiedAmount / m.plannedAmount) * 100))
                  : 0;
              const isLast = idx === milestones.length - 1;
              const { kind, pill } = getNodeMeta(m);

              return (
                <li key={m.id} className="relative flex gap-3 pb-3.5 last:pb-0">
                  {/* 左侧时间轴节点圆点与连续连接线 */}
                  <div className="relative flex w-6 shrink-0 flex-col items-center">
                    <span
                      className={`relative z-10 mt-0.5 flex h-6 w-6 items-center justify-center rounded-full text-[10.5px] font-bold tabular-nums transition-all ${
                        kind === 'settled'
                          ? 'bg-[#0F8A5F] text-white shadow-[0_1px_4px_rgba(15,138,95,0.28)]'
                          : kind === 'overdue'
                          ? 'bg-[#DC2626] text-white ring-4 ring-rose-100'
                          : kind === 'due'
                          ? 'bg-[#2356D8] text-white ring-4 ring-[#EEF3FF]'
                          : 'border border-[#CBD5E1] bg-white text-slate-500'
                      }`}
                    >
                      {kind === 'settled' ? (
                        <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                      ) : (
                        m.seqNo
                      )}
                    </span>
                    {!isLast && (
                      <span
                        aria-hidden="true"
                        className={`mt-1 w-[2px] flex-1 rounded-full ${
                          kind === 'settled' ? 'bg-[#0F8A5F]/45' : 'bg-[#E2E8F0]'
                        }`}
                      />
                    )}
                  </div>

                  {/* 右侧里程碑内容行（零套盒，细分割线与清晰层次） */}
                  <div
                    className={`min-w-0 flex-1 ${
                      !isLast ? 'border-b border-[#EDF2F7] pb-3.5' : ''
                    }`}
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12.5px] font-semibold text-slate-900">
                            {m.stageName}
                          </span>
                          <span className="rounded bg-[#F3F6FA] px-1.5 py-px text-[10.5px] font-semibold tabular-nums text-slate-600">
                            {m.ratioPct}%
                          </span>
                          {pill}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                          <span>{MILESTONE_TRIGGER_LABELS[m.triggerEvent]}</span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="tabular-nums">
                            {m.dueDate ? `到期 ${m.dueDate}` : `宽限 ${m.graceDays} 天`}
                          </span>
                        </div>

                        {/* 金额明细 + 迷你进度条 */}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] tabular-nums">
                          <span className="text-slate-600">
                            应收 <strong className="font-semibold text-slate-900">{fmt(m.plannedAmount)}</strong>
                          </span>
                          <span className="text-[#0F8A5F]">
                            已收 <strong>{fmt(m.verifiedAmount)}</strong>
                          </span>
                          {remaining > 0 && (
                            <span className="font-semibold text-[#DC2626]">
                              待收 {fmt(remaining)}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          <div className="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-[#EDF2F7]">
                            <motion.div
                              initial={false}
                              animate={{ width: `${pct}%` }}
                              transition={{ duration: 0.3, ease: EASE_OUT }}
                              className={`h-full rounded-full ${
                                kind === 'settled'
                                  ? 'bg-[#0F8A5F]'
                                  : kind === 'overdue'
                                  ? 'bg-[#DC2626]'
                                  : 'bg-[#2356D8]'
                              }`}
                            />
                          </div>
                          <span className="text-[10.5px] font-semibold tabular-nums text-slate-400">
                            {pct}%
                          </span>
                        </div>
                      </div>

                      {/* 右侧快捷动作 */}
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5 pt-0.5">
                        {!deliveryEnabled && m.status === 'pending_trigger' && approved && (
                          <button
                            type="button"
                            disabled={triggeringSeq === m.seqNo}
                            onClick={() => handleManualTrigger(m.seqNo)}
                            className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-50 px-2.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200 transition hover:bg-amber-100 active:scale-[0.98]"
                          >
                            {triggeringSeq === m.seqNo ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Play className="h-3 w-3" />
                            )}
                            <span>{triggeringSeq === m.seqNo ? '处理中' : '确认达标'}</span>
                          </button>
                        )}
                        {remaining > 0 && approved && (
                          <>
                            <button
                              type="button"
                              title={`填入 ${m.stageName} 开票金额 ${fmt(remaining)}`}
                              onClick={() => onPrefillInvoice(remaining, m.stageName)}
                              className="inline-flex h-7 items-center gap-1 rounded-md bg-white px-2.5 text-[11px] font-semibold text-slate-700 ring-1 ring-[#DCE4F0] transition hover:border-[#93B4FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8] active:scale-[0.98]"
                            >
                              <FileText className="h-3 w-3" />
                              <span>去开票</span>
                            </button>
                            <button
                              type="button"
                              title={`填入 ${m.stageName} 核销金额 ${fmt(remaining)}`}
                              onClick={() => onPrefillReceipt(remaining, m.stageName)}
                              className="inline-flex h-7 items-center gap-1 rounded-md bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] transition hover:bg-[#DCE7FE] active:scale-[0.98]"
                            >
                              <Banknote className="h-3 w-3" />
                              <span>去核销</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </motion.ol>
        )}
      </AnimatePresence>
    </div>
  );
};
