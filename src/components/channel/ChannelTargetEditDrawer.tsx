import React, { useEffect, useState } from 'react';
import { InputNumber } from 'antd';
import { Loader2, Target } from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { assetChannelApi, type AdaptedChannelPartnerRecord } from '@/services/api/assetChannel.api';

interface ChannelTargetEditDrawerProps {
  partner: AdaptedChannelPartnerRecord | null;
  year?: number;
  onClose: () => void;
  onSaved: () => void;
  onError?: (msg: string) => void;
}

export const ChannelTargetEditDrawer: React.FC<ChannelTargetEditDrawerProps> = ({
  partner,
  year = 2026,
  onClose,
  onSaved,
  onError,
}) => {
  const [annualTarget, setAnnualTarget] = useState(0);
  const [oppTarget, setOppTarget] = useState(0);
  const [newSignTarget, setNewSignTarget] = useState(0);
  const [qTargets, setQTargets] = useState({ Q1: 0, Q2: 0, Q3: 0, Q4: 0 });
  const [devGoalNote, setDevGoalNote] = useState('');
  const [workPlanNote, setWorkPlanNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!partner) return;
    const ann = partner.annualTarget || 0;
    setAnnualTarget(ann);
    setOppTarget(partner.oppTarget || Math.round(ann * 1.3));
    setNewSignTarget(partner.newSignTarget || Math.round(ann * 0.3));
    const existingQ = (partner as { qTargets?: { Q1: number; Q2: number; Q3: number; Q4: number } }).qTargets;
    setQTargets(
      existingQ ?? {
        Q1: Math.round(ann * 0.2),
        Q2: Math.round(ann * 0.24),
        Q3: Math.round(ann * 0.26),
        Q4: Math.max(0, ann - Math.round(ann * 0.7)),
      }
    );
    setDevGoalNote(partner.devGoalNote || '');
    setWorkPlanNote(partner.workPlanNote || '');
  }, [partner, year]);

  const handleQuarterChange = (q: 'Q1' | 'Q2' | 'Q3' | 'Q4', val: number) => {
    const next = { ...qTargets, [q]: Math.max(0, val) };
    setQTargets(next);
    setAnnualTarget(next.Q1 + next.Q2 + next.Q3 + next.Q4);
  };

  const handleAnnualChange = (val: number) => {
    const ann = Math.max(0, val);
    setAnnualTarget(ann);
    setQTargets({
      Q1: Math.round(ann * 0.2),
      Q2: Math.round(ann * 0.24),
      Q3: Math.round(ann * 0.26),
      Q4: Math.max(0, ann - Math.round(ann * 0.7)),
    });
  };

  const handleSave = async () => {
    if (!partner || saving) return;
    setSaving(true);
    try {
      await assetChannelApi.saveChannelTarget(partner.id, {
        year,
        annualTarget,
        oppTarget,
        newSignTarget,
        qTargets,
        devGoalNote,
        workPlanNote,
      });
      onSaved();
      onClose();
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '保存渠道目标失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={Boolean(partner)}
      onClose={() => !saving && onClose()}
      title={partner ? `目标与工作计划 · ${partner.name}` : '目标与工作计划'}
      widthClass="max-w-lg"
      footer={
        <div className="flex w-full justify-end gap-2">
          <button type="button" disabled={saving} onClick={onClose} className="oa-btn-ghost text-xs">
            取消
          </button>
          <button type="button" disabled={saving} onClick={() => void handleSave()} className="oa-btn-primary text-xs">
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{saving ? '保存中...' : '保存目标与计划'}</span>
          </button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <DrawerSection title={`${year} 年度业绩与商机目标 · 万元`} icon={<Target className="h-3.5 w-3.5" />}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-slate-500">年度业绩目标</label>
              <InputNumber aria-label="年度业绩目标（万元）" disabled={saving} min={0} precision={0} value={annualTarget} onChange={(v) => handleAnnualChange(Number(v) || 0)} className="!w-full tabular-nums" />
            </div>
            <div>
              <label className="mb-1 block text-slate-500">商机储备目标</label>
              <InputNumber aria-label="商机储备目标（万元）" disabled={saving} min={0} precision={0} value={oppTarget} onChange={(v) => setOppTarget(Math.max(0, Number(v) || 0))} className="!w-full tabular-nums" />
            </div>
            <div>
              <label className="mb-1 block text-slate-500">新签拓展目标</label>
              <InputNumber aria-label="新签拓展目标（万元）" disabled={saving} min={0} precision={0} value={newSignTarget} onChange={(v) => setNewSignTarget(Math.max(0, Number(v) || 0))} className="!w-full tabular-nums" />
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-[#EDF2F7] pt-3 sm:grid-cols-4">
            {(['Q1', 'Q2', 'Q3', 'Q4'] as const).map((q) => (
              <div key={q}>
                <label className="mb-1 block text-[11px] text-slate-500">{q} 目标</label>
                <InputNumber
                  aria-label={`${q} 目标（万元）`}
                  disabled={saving}
                  min={0}
                  precision={0}
                  value={qTargets[q]}
                  onChange={(v) => handleQuarterChange(q, Number(v) || 0)}
                  className="!w-full tabular-nums"
                />
              </div>
            ))}
          </div>
        </DrawerSection>
        <DrawerSection title="发展目标与阶段工作计划">
          <div className="space-y-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">发展目标</label>
              <textarea
                rows={3}
                aria-label="发展目标" disabled={saving}
                value={devGoalNote}
                onChange={(e) => setDevGoalNote(e.target.value)}
                placeholder="明确年度续费底盘与战略新品突破目标"
                className="oa-input min-h-[76px] resize-none py-2"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">阶段工作计划</label>
              <textarea
                rows={3}
                aria-label="阶段工作计划" disabled={saving}
                value={workPlanNote}
                onChange={(e) => setWorkPlanNote(e.target.value)}
                placeholder="填写月度高层互访、联合沙龙或重点大单跟进排期"
                className="oa-input min-h-[76px] resize-none py-2"
              />
            </div>
          </div>
        </DrawerSection>
      </div>
    </Drawer>
  );
};
