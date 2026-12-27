import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, Banknote, CalendarClock, CheckCircle2, ChevronDown,
  Edit3, FileText, Play, Plus, Save, Trash2,
} from 'lucide-react';
import {
  buildMilestonePresetItems, diffDaysFromToday, getContractMilestones, manualTriggerMilestone,
  MILESTONE_PRESETS, MILESTONE_TRIGGER_LABELS, saveContractMilestones, splitAmountByRatiosCents,
  type ContractMilestoneItem, type MilestonePresetKey, type MilestoneTriggerEvent, type SaveMilestoneItemInput,
} from '@/services/api/commerceUpgrade.api';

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
  'on_sign', 'on_full_outbound', 'on_pmp_initial', 'on_pmp_final', 'on_warranty_end',
];

const fmt = (v: number) => `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const ContractMilestoneRail: React.FC<ContractMilestoneRailProps> = ({
  contractId, contractTotalAmount, receivedAmount, contractDate, paymentTermDays,
  deliveryEnabled, approved, reloadToken = 0, onPrefillReceipt, onPrefillInvoice, onToast,
}) => {
  const [milestones, setMilestones] = useState<ContractMilestoneItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts] = useState<SaveMilestoneItemInput[]>([]);
  const [saving, setSaving] = useState(false);
  const [triggeringSeq, setTriggeringSeq] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void getContractMilestones(
      contractId,
      { totalAmount: contractTotalAmount, receivedAmount, contractDate, paymentTermDays },
      controller.signal
    )
      .then((res) => { if (!controller.signal.aborted) setMilestones(res.data); })
      .catch(() => { if (!controller.signal.aborted) setMilestones([]); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [contractId, contractTotalAmount, receivedAmount, contractDate, paymentTermDays, reloadToken]);

  const applyPreset = async (presetKey: MilestonePresetKey) => {
    const nextDrafts = buildMilestonePresetItems(presetKey, contractTotalAmount, paymentTermDays);
    if (editing) return setDrafts(nextDrafts);
    setSaving(true);
    try {
      const res = await saveContractMilestones(contractId, nextDrafts, { receivedAmount, contractDate });
      setMilestones(res.data);
      const label = MILESTONE_PRESETS.find((p) => p.key === presetKey)?.label || '';
      onToast(`已套用「${label}」收款节点`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存收款节点失败', 'error');
    } finally { setSaving(false); }
  };

  const startEditing = () => {
    setDrafts(
      milestones.length > 0
        ? milestones.map((m, idx) => ({
            seqNo: idx + 1, stageName: m.stageName, ratioPct: m.ratioPct,
            plannedAmount: m.plannedAmount, triggerEvent: m.triggerEvent, graceDays: m.graceDays,
          }))
        : buildMilestonePresetItems('split_3_4_2_1', contractTotalAmount, paymentTermDays)
    );
    setEditing(true);
  };

  const draftRatioSum = useMemo(() => Math.round(drafts.reduce((s, d) => s + (Number(d.ratioPct) || 0), 0) * 100) / 100, [drafts]);
  const draftAmountSum = useMemo(() => Math.round(drafts.reduce((s, d) => s + (Number(d.plannedAmount) || 0), 0) * 100) / 100, [drafts]);
  const amountDiff = Math.round((contractTotalAmount - draftAmountSum) * 100) / 100;
  const draftValid = drafts.length > 0 && Math.abs(draftRatioSum - 100) < 0.01 && Math.abs(amountDiff) < 0.01;

  const updateDraftRatio = (idx: number, ratioPct: number) => {
    setDrafts((prev) => {
      const next = prev.map((d, i) => (i === idx ? { ...d, ratioPct } : d));
      const amounts = splitAmountByRatiosCents(contractTotalAmount, next.map((d) => Number(d.ratioPct) || 0));
      return next.map((d, i) => ({ ...d, plannedAmount: amounts[i] ?? 0 }));
    });
  };

  const updateDraftField = (idx: number, patch: Partial<SaveMilestoneItemInput>) =>
    setDrafts((prev) => prev.map((d, i) => (i === idx ? { ...d, ...patch } : d)));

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
    } finally { setSaving(false); }
  };

  const handleManualTrigger = async (seqNo: number) => {
    setTriggeringSeq(seqNo);
    try {
      const res = await manualTriggerMilestone(contractId, seqNo, {
        totalAmount: contractTotalAmount, receivedAmount, contractDate,
      });
      setMilestones((prev) => prev.map((m) => (m.seqNo === seqNo ? res.data : m)));
      onToast('已确认达标并开始起算账期', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '确认达标失败', 'error');
    } finally { setTriggeringSeq(null); }
  };

  const renderStatusPill = (m: ContractMilestoneItem) => {
    if (m.status === 'settled') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
          <CheckCircle2 className="h-3 w-3" />已收齐
        </span>
      );
    }
    const diff = diffDaysFromToday(m.dueDate);
    if (m.status === 'overdue' || (m.status === 'triggered_due' && diff !== null && diff < 0)) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-rose-200 tabular-nums">
          <AlertCircle className="h-3 w-3" />已超期 {diff !== null ? Math.abs(diff) : 1} 天
        </span>
      );
    }
    if (m.status === 'triggered_due') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-amber-200 tabular-nums">
          <CalendarClock className="h-3 w-3" />{diff !== null ? `已达标待收 · 剩 ${diff} 天` : '已达标待收'}
        </span>
      );
    }
    return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-500">待交付触发</span>;
  };

  return (
    <div className="space-y-3 border-b border-[#EDF2F7] pb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
          <CalendarClock className="h-4 w-4 text-[#2356D8]" />分期收款里程碑
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {MILESTONE_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              disabled={saving}
              onClick={() => applyPreset(p.key)}
              className="rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
            >
              {p.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => (editing ? setEditing(false) : startEditing())}
            className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] hover:bg-[#DCE7FE]"
          >
            {!editing && <Edit3 className="h-3 w-3" />}
            {editing ? '取消编辑' : '自定义'}
          </button>
        </div>
      </div>

      {editing ? (
        <div className="space-y-2.5">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[580px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[11px] font-semibold text-slate-500">
                  <th className="py-1.5 pr-2">期次名称</th>
                  <th className="w-20 py-1.5 px-2">比例%</th>
                  <th className="w-32 py-1.5 px-2">计划金额（元）</th>
                  <th className="w-36 py-1.5 px-2">触发节点</th>
                  <th className="w-20 py-1.5 px-2">宽限天</th>
                  <th className="w-9 py-1.5 pl-1" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2F7]">
                {drafts.map((d, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 pr-2">
                      <input value={d.stageName} onChange={(e) => updateDraftField(idx, { stageName: e.target.value })} className="oa-input h-8 text-xs" />
                    </td>
                    <td className="py-1.5 px-2">
                      <input type="number" min={0} max={100} value={d.ratioPct} onChange={(e) => updateDraftRatio(idx, Number(e.target.value) || 0)} className="oa-input h-8 text-right text-xs tabular-nums" />
                    </td>
                    <td className="py-1.5 px-2">
                      <input type="number" step="0.01" min={0} value={d.plannedAmount} onChange={(e) => updateDraftField(idx, { plannedAmount: Number(e.target.value) || 0 })} className="oa-input h-8 text-right text-xs tabular-nums" />
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="relative">
                        <select value={d.triggerEvent} onChange={(e) => updateDraftField(idx, { triggerEvent: e.target.value as MilestoneTriggerEvent })} className="oa-input h-8 appearance-none pr-6 text-xs">
                          {TRIGGER_OPTIONS.map((ev) => <option key={ev} value={ev}>{MILESTONE_TRIGGER_LABELS[ev]}</option>)}
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                      </div>
                    </td>
                    <td className="py-1.5 px-2">
                      <input type="number" min={0} value={d.graceDays} onChange={(e) => updateDraftField(idx, { graceDays: Math.max(0, Number(e.target.value) || 0) })} className="oa-input h-8 text-right text-xs tabular-nums" />
                    </td>
                    <td className="py-1.5 pl-1 text-right">
                      {drafts.length > 1 && (
                        <button type="button" onClick={() => setDrafts((p) => p.filter((_, i) => i !== idx))} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <button
                type="button"
                onClick={() => setDrafts((p) => [...p, { seqNo: p.length + 1, stageName: `第 ${p.length + 1} 期款`, ratioPct: 0, plannedAmount: 0, triggerEvent: 'on_pmp_final', graceDays: 15 }])}
                className="inline-flex items-center gap-1 font-medium text-[#2356D8] hover:underline"
              >
                <Plus className="h-3.5 w-3.5" />新增一期
              </button>
              <span className={Math.abs(draftRatioSum - 100) < 0.01 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}>比例合计 {draftRatioSum}%</span>
              <span className={Math.abs(amountDiff) < 0.01 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'}>
                金额合计 {fmt(draftAmountSum)}{Math.abs(amountDiff) >= 0.01 && `（差额 ${fmt(amountDiff)}）`}
              </span>
            </div>
            <button type="button" disabled={!draftValid || saving} onClick={handleSaveDrafts} className="oa-btn-brand h-8 px-3 text-xs">
              <Save className="h-3.5 w-3.5" />{saving ? '保存中...' : '保存节点'}
            </button>
          </div>
        </div>
      ) : loading ? (
        <div className="py-4 text-center text-xs text-slate-400">加载分期计划中...</div>
      ) : (
        <div className="divide-y divide-[#EDF2F7]">
          {milestones.map((m) => {
            const remaining = Math.max(0, Math.round((m.plannedAmount - m.verifiedAmount) * 100) / 100);
            const pct = m.plannedAmount > 0 ? Math.min(100, Math.round((m.verifiedAmount / m.plannedAmount) * 100)) : 0;
            return (
              <div key={m.id} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#EEF3FF] text-[10.5px] font-bold text-[#1D46B8] tabular-nums">{m.seqNo}</span>
                    <span className="font-semibold text-slate-900">{m.stageName}</span>
                    <span className="text-[11px] font-semibold tabular-nums text-slate-500">{m.ratioPct}%</span>
                    {renderStatusPill(m)}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-slate-500">
                    <span>应收 {fmt(m.plannedAmount)}</span>
                    <span className="text-[#0F8A5F]">已核销 {fmt(m.verifiedAmount)}</span>
                    {remaining > 0 && <span className="font-semibold text-[#DC2626]">余额 {fmt(remaining)}</span>}
                    <span>{MILESTONE_TRIGGER_LABELS[m.triggerEvent]}{m.dueDate ? ` · 到期 ${m.dueDate}` : ` · 宽限 ${m.graceDays} 天`}</span>
                  </div>
                  <div className="h-1 w-full max-w-xs overflow-hidden rounded-full bg-[#EDF2F7]">
                    <div
                      className={`h-full transition-all duration-200 ${m.status === 'settled' ? 'bg-[#0F8A5F]' : m.status === 'overdue' ? 'bg-[#DC2626]' : 'bg-[#2356D8]'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {!deliveryEnabled && m.status === 'pending_trigger' && approved && (
                    <button
                      type="button"
                      disabled={triggeringSeq === m.seqNo}
                      onClick={() => handleManualTrigger(m.seqNo)}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-50 px-2.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200 hover:bg-amber-100"
                    >
                      <Play className="h-3 w-3" />{triggeringSeq === m.seqNo ? '处理中...' : '确认达标'}
                    </button>
                  )}
                  {remaining > 0 && approved && (
                    <>
                      <button type="button" onClick={() => onPrefillInvoice(remaining, m.stageName)} className="inline-flex h-7 items-center gap-1 rounded-md bg-[#F8FAFC] px-2.5 text-[11px] font-semibold text-slate-700 ring-1 ring-[#DCE4F0] hover:bg-[#EEF3FF] hover:text-[#1D46B8]">
                        <FileText className="h-3 w-3" />去开票
                      </button>
                      <button type="button" onClick={() => onPrefillReceipt(remaining, m.stageName)} className="inline-flex h-7 items-center gap-1 rounded-md bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#DCE7FE]">
                        <Banknote className="h-3 w-3" />去核销
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
