import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, Save, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import {
  DISTRIBUTOR_SERVICE_TYPES,
  getDeliveryStageTemplates,
  saveDeliveryStageTemplate,
  type DeliveryStageDef,
  type DeliveryStageTemplate,
  type DistributorServiceType,
} from '@/services/api/delivery.api';

interface Props {
  open: boolean;
  channelEnabled: boolean;
  onClose: () => void;
  operatorName: string;
  onSaved?: (template: DeliveryStageTemplate) => void;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

interface EditableStage extends DeliveryStageDef {
  _uid: string;
}

let stageUidSeq = 1;
const toEditableStages = (list: DeliveryStageDef[]): EditableStage[] =>
  list.map((s) => ({
    ...s,
    checks: [...s.checks],
    _uid: `stg-${stageUidSeq++}`,
  }));

export const DeliveryStageTemplateModal: React.FC<Props> = ({
  open,
  channelEnabled,
  onClose,
  operatorName,
  onSaved,
  onNotify,
}) => {
  const serviceTypes = DISTRIBUTOR_SERVICE_TYPES.filter(
    (type) => channelEnabled || (type !== '总代服务' && type !== '渠道服务')
  );
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [templates, setTemplates] = useState<DeliveryStageTemplate[]>([]);
  const [serviceType, setServiceType] = useState<DistributorServiceType>(channelEnabled ? '总代服务' : '服务中心');
  const [stages, setStages] = useState<EditableStage[]>([]);
  const [newCheckDrafts, setNewCheckDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setFailed(false);
    setLoading(true);
    setNewCheckDrafts({});
    void getDeliveryStageTemplates()
      .then((list) => {
        if (!alive) return;
        setTemplates(list);
        const visible = list.filter((template) => serviceTypes.includes(template.serviceType));
        const current = visible.find((template) => template.serviceType === serviceType) || visible[0];
        setServiceType(current?.serviceType ?? (channelEnabled ? '总代服务' : '服务中心'));
        setStages(current ? toEditableStages(current.stages) : []);
      })
      .catch((err) => {
        if (alive) setFailed(true);
        if (alive) onNotify(err instanceof Error ? err.message : '加载阶段模板失败', 'error');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
  }, [open, channelEnabled, retry]);

  const handleSelectServiceType = (nextType: DistributorServiceType) => {
    if (nextType === serviceType) return;
    setTemplates((prev) =>
      prev.map((t) =>
        t.serviceType === serviceType
          ? {
              ...t,
              stages: stages.map(({ code, label, checks }) => ({ code, label, checks: [...checks] })),
            }
          : t
      )
    );
    setServiceType(nextType);
    const found = templates.find((t) => t.serviceType === nextType);
    setStages(found ? toEditableStages(found.stages) : []);
    setNewCheckDrafts({});
  };

  const moveStage = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= stages.length) return;
    setStages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const addStage = () => {
    const seq = stages.length + 1;
    setStages((prev) => [
      ...prev,
      { _uid: `stg-${stageUidSeq++}`, code: `阶段${seq}`, label: `新交付阶段 ${seq}`, checks: ['关键检查项'] },
    ]);
  };

  const removeStage = (idx: number) => {
    if (stages.length <= 1) {
      onNotify('至少保留 1 个交付阶段', 'warning');
      return;
    }
    const removedUid = stages[idx]?._uid;
    setStages((prev) => prev.filter((_, i) => i !== idx));
    if (removedUid) {
      setNewCheckDrafts((prev) => {
        const next = { ...prev };
        delete next[removedUid];
        return next;
      });
    }
  };

  const addCheckItem = (stageUid: string) => {
    const text = (newCheckDrafts[stageUid] || '').trim();
    if (!text) return;
    setStages((prev) =>
      prev.map((s) => (s._uid === stageUid ? { ...s, checks: [...s.checks, text] } : s))
    );
    setNewCheckDrafts((prev) => ({ ...prev, [stageUid]: '' }));
  };

  const removeCheckItem = (stageUid: string, checkIdx: number) => {
    setStages((prev) =>
      prev.map((s) =>
        s._uid === stageUid ? { ...s, checks: s.checks.filter((_, c) => c !== checkIdx) } : s
      )
    );
  };

  const handleSave = async () => {
    if (saving) return;
    if (stages.length === 0) {
      onNotify('至少需要配置 1 个交付阶段', 'warning');
      return;
    }
    if (stages.some((s) => !s.label.trim())) {
      onNotify('请填写每个阶段的名称', 'warning');
      return;
    }
    const labels = stages.map((s) => s.label.trim());
    if (new Set(labels).size !== labels.length) {
      onNotify('存在重复的阶段名称，请修改后保存', 'warning');
      return;
    }
    setSaving(true);
    try {
      const cleanStages: DeliveryStageDef[] = stages.map(({ code, label, checks }) => ({
        code: code.trim() || label.trim(),
        label: label.trim(),
        checks: checks.map((c) => c.trim()).filter(Boolean),
      }));
      const saved = await saveDeliveryStageTemplate({
        serviceType,
        stages: cleanStages,
        updatedBy: operatorName,
      });
      setTemplates((prev) =>
        prev.some((t) => t.serviceType === saved.serviceType)
          ? prev.map((t) => (t.serviceType === saved.serviceType ? saved : t))
          : [...prev, saved]
      );
      onSaved?.(saved);
      onNotify(`「${serviceType}」交付阶段已保存`, 'success');
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!saving) onClose(); }}
      title="交付流程阶段配置"
      icon={<SlidersHorizontal className="h-4 w-4" />}
      maxWidthClass="max-w-2xl"
      footer={
        <>
          <button type="button" disabled={saving} onClick={onClose} className="oa-btn-ghost text-xs">取消</button>
          <button type="button" disabled={saving || loading || failed} onClick={() => void handleSave()} className="oa-btn-brand text-xs">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? '保存中...' : '保存配置'}
          </button>
        </>
      }
    >
      {failed && (
        <div role="alert" className="mb-3 flex items-center justify-between gap-2 text-xs text-[#B45309]">
          阶段配置加载失败
          <button type="button" onClick={() => setRetry((n) => n + 1)} className="oa-btn-ghost min-h-8">重试</button>
        </div>
      )}
      <fieldset disabled={saving || loading || failed} className="space-y-4 text-xs disabled:opacity-75">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {serviceTypes.map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={serviceType === st}
                onClick={() => handleSelectServiceType(st)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  serviceType === st
                    ? 'bg-[#2356D8] text-white'
                    : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E8EEF7] hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <button type="button" onClick={addStage} className="oa-btn-subtle min-h-8 px-2.5 text-[11px]">
            <Plus className="h-3.5 w-3.5" />
            新增阶段
          </button>
        </div>

        <div className="space-y-3">
          {loading && stages.length === 0 ? (
            <div className="space-y-2 py-2">
              <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
            </div>
          ) : (
          stages.map((st, idx) => (
            <div key={st._uid} className="border-b border-[#EDF2F7] pb-3 last:border-b-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#EEF3FF] text-[11px] font-bold text-[#2356D8] tabular-nums">
                  {idx + 1}
                </span>
                <input
                  aria-label={`第 ${idx + 1} 阶段阶段简称`}
                  value={st.code}
                  onChange={(e) => setStages((p) => p.map((x) => (x._uid === st._uid ? { ...x, code: e.target.value } : x)))}
                  placeholder="阶段简称"
                  className="oa-input w-24"
                />
                <input
                  aria-label={`第 ${idx + 1} 阶段阶段名称`}
                  value={st.label}
                  onChange={(e) => setStages((p) => p.map((x) => (x._uid === st._uid ? { ...x, label: e.target.value } : x)))}
                  placeholder="阶段名称 *"
                  className="oa-input min-w-[140px] flex-1"
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    aria-label={`第 ${idx + 1} 阶段上移`}
                    onClick={() => moveStage(idx, -1)}
                    className="rounded-md border border-[#E2E8F0] p-1 text-slate-500 hover:bg-[#F3F6FA] disabled:opacity-35"
                    title="上移"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === stages.length - 1}
                    aria-label={`第 ${idx + 1} 阶段下移`}
                    onClick={() => moveStage(idx, 1)}
                    className="rounded-md border border-[#E2E8F0] p-1 text-slate-500 hover:bg-[#F3F6FA] disabled:opacity-35"
                    title="下移"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={stages.length <= 1}
                    aria-label={`第 ${idx + 1} 阶段移除阶段`}
                    onClick={() => removeStage(idx)}
                    className="rounded-md border border-[#E2E8F0] p-1 text-slate-400 hover:border-rose-200 hover:text-[#DC2626] disabled:cursor-not-allowed disabled:opacity-35"
                    title={stages.length <= 1 ? '至少保留 1 个阶段' : '删除阶段'}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-8">
                {st.checks.map((chk, cIdx) => (
                  <span
                    key={`${st._uid}-chk-${cIdx}`}
                    className="inline-flex max-w-full break-words items-center gap-1 rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11px] text-slate-700"
                  >
                    <span className="min-w-0 break-all">{chk}</span>
                    <button
                      type="button"
                      onClick={() => removeCheckItem(st._uid, cIdx)}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-slate-500 hover:text-[#DC2626]"
                      aria-label={`移除 ${chk}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                <div className="inline-flex items-center gap-1">
                  <input
                    aria-label={`第 ${idx + 1} 阶段新增检查项`}
                    value={newCheckDrafts[st._uid] || ''}
                    onChange={(e) => setNewCheckDrafts((p) => ({ ...p, [st._uid]: e.target.value }))}
                    onKeyDown={(e) => { if (!e.nativeEvent.isComposing && e.key === 'Enter') { e.preventDefault(); addCheckItem(st._uid); } }}
                    placeholder="添加检查项，回车确认"
                    className="h-8 w-36 rounded-md border border-[#DCE4F0] bg-white px-2 text-[11px] outline-none focus:border-[#2356D8]"
                  />
                  <button
                    type="button"
                    disabled={!(newCheckDrafts[st._uid] || '').trim()}
                    onClick={() => addCheckItem(st._uid)}
                    className="h-8 rounded-md bg-[#EEF3FF] px-2 text-[11px] font-medium text-[#2356D8] hover:bg-[#DCE7FF] disabled:opacity-45"
                  >
                    添加
                  </button>
                </div>
              </div>
            </div>
          ))
          )}
        </div>
      </fieldset>
    </Modal>
  );
};
