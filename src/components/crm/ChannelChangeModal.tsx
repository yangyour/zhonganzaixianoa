import { API_MODE } from '@/services/http';
import React, { useEffect, useState } from 'react';
import { Select } from 'antd';
import { ArrowRight, CheckCircle2, Clock, GitCompareArrows, XCircle } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { assetChannelApi } from '@/services/api/assetChannel.api';
import {
  CHANNEL_PARTNER_OPTIONS,
  loadProjectChannelChanges,
  requestProjectChannelChange,
  reviewProjectChannelChange,
  type ProjectChannelChangeRecord,
} from '@/services/api/salesProject.api';
import { useOAStore } from '@/store/OAStoreContext';

export interface ChannelChangeTarget {
  projectId: string;
  projectName: string;
  customerName: string;
  fromChannelId: string;
  fromChannelName: string;
  fromChannelLevel?: string;
}

interface ChannelChangeModalProps {
  open: boolean;
  target: ChannelChangeTarget | null;
  onClose: () => void;
  onChanged: () => void;
}

export const ChannelChangeModal: React.FC<ChannelChangeModalProps> = ({
  open,
  target,
  onClose,
  onChanged,
}) => {
  const { user, hasPermission, pushToast } = useOAStore();
  const canApproveChange = Boolean(user?.isAdmin || hasPermission('workflow:batchApprove'));
  const [toChannelId, setToChannelId] = useState<string>('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [records, setRecords] = useState<ProjectChannelChangeRecord[]>([]);
  const [liveChannels, setLiveChannels] = useState(CHANNEL_PARTNER_OPTIONS);
  const [currentDisplayChannel, setCurrentDisplayChannel] = useState<{ id: string; name: string; level?: string }>({
    id: '',
    name: '',
  });

  useEffect(() => {
    if (!open || !target) return;
    setToChannelId('');
    setReason('');
    setCurrentDisplayChannel({
      id: target.fromChannelId || '',
      name: target.fromChannelName || '直客',
      level: target.fromChannelLevel,
    });
    let active = true;
    setRecords([]);
    if (API_MODE === 'remote') setLiveChannels([]);
    void loadProjectChannelChanges(target.projectId)
      .then((items) => { if (active) setRecords(items); })
      .catch(() => { if (active) pushToast('渠道变更记录加载失败', 'error'); });
    void assetChannelApi
      .listChannels({ mode: 'archive' })
      .then((res) => {
        if (active && res.items.length > 0) {
          const merged = new Map((API_MODE === 'remote' ? [] : CHANNEL_PARTNER_OPTIONS).map((c) => [c.id, c]));
          res.items.forEach((p) => {
            if (!p.isPublicSea) {
              merged.set(p.id, {
                id: p.id,
                code: p.code || p.id,
                name: p.name,
                tier: p.level || p.tier,
                region: p.region,
                owner: p.owner || '',
                contactName: p.contactName || '',
                contactPhone: p.contactPhone || '',
              });
            }
          });
          setLiveChannels(Array.from(merged.values()));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [open, target?.projectId, target?.fromChannelId, target?.fromChannelName, target?.fromChannelLevel]);

  const hasPendingChange = records.some((r) => r.status === 'PENDING');
  const busy = submitting || Boolean(reviewingId);

  const handleSubmit = async () => {
    if (!target || busy) return;
    if (hasPendingChange) {
      pushToast('当前已有待审批的渠道变更申请，请先处理后再提交', 'warning');
      return;
    }
    if (!reason.trim()) {
      pushToast('请填写渠道变更原因', 'warning');
      return;
    }
    const chosen = liveChannels.find((c) => c.id === toChannelId);
    const nextChannelId = toChannelId === '__direct__' ? '' : chosen?.id || '';
    const nextChannelName = toChannelId === '__direct__' ? '直客' : chosen?.name || '';
    const nextChannelLevel = chosen?.tier || '';

    if (toChannelId === '') {
      pushToast('请选择目标渠道伙伴', 'warning');
      return;
    }
    if (nextChannelId === currentDisplayChannel.id) {
      pushToast('目标渠道与当前渠道一致，请重新选择', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestProjectChannelChange(target.projectId, {
        projectName: target.projectName,
        fromChannelId: currentDisplayChannel.id,
        fromChannelName: currentDisplayChannel.name || '直客',
        toChannelId: nextChannelId,
        toChannelName: nextChannelName,
        toChannelLevel: nextChannelLevel,
        reason: reason.trim(),
        applicantName: user?.name || '陈志远',
      });
      setRecords((list) => [res.data, ...list]);
      setToChannelId('');
      setReason('');
      onChanged();
      pushToast(
        res.data.status === 'PENDING' ? '渠道变更申请已提交，待审批确认' : '渠道变更已更新',
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '提交变更申请失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (changeId: string, decision: 'APPROVED' | 'REJECTED') => {
    if (!target || !canApproveChange || busy) return;
    setReviewingId(changeId);
    try {
      const targetRec = records.find((r) => r.id === changeId);
      const result = await reviewProjectChannelChange(changeId, decision, user?.name || '销售总监');
      if (result.data?.status === 'PENDING') {
        pushToast('已提交，等待下一步审批', 'success');
        onChanged();
        return;
      }
      if (decision === 'APPROVED' && targetRec) {
        setCurrentDisplayChannel({
          id: targetRec.toChannelId,
          name: targetRec.toChannelName,
          level: targetRec.toChannelLevel,
        });
      }
      setRecords(await loadProjectChannelChanges(target.projectId));
      onChanged();
      pushToast(decision === 'APPROVED' ? '已审批通过，项目关联渠道已更新' : '已驳回渠道变更申请', decision === 'APPROVED' ? 'success' : 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '审批操作失败', 'error');
    } finally {
      setReviewingId(null);
    }
  };

  return (
    <Modal
      open={open && Boolean(target)}
      onClose={() => !busy && onClose()}
      title="渠道变更申请"
      subtitle={target ? `${target.customerName} · ${target.projectName}` : ''}
      icon={<GitCompareArrows className="h-4 w-4" />}
      tone="brand"
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button type="button" disabled={busy} onClick={onClose} className="oa-btn-ghost h-8 text-xs">
            关闭
          </button>
          <button
            type="button"
            disabled={busy || hasPendingChange || !toChannelId || !reason.trim()}
            title={hasPendingChange ? '请先处理当前审批中的申请' : undefined}
            onClick={() => void handleSubmit()}
            className="oa-btn-brand h-8 px-3.5 text-xs disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? '提交中...' : '提交变更申请'}
          </button>
        </>
      }
    >
      {target && (
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-2 text-[11.5px]">
            <span className="font-semibold text-slate-700">
              {currentDisplayChannel.name || '直客'}
            </span>
            {currentDisplayChannel.level && (
              <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D46B8]">
                {currentDisplayChannel.level}
              </span>
            )}
            <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
            <span className="truncate text-slate-600">{target.customerName}</span>
            <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
            <span className="truncate font-medium text-slate-900">{target.projectName}</span>
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-700">
              目标渠道伙伴 <span className="text-[#DC2626]">*</span>
            </label>
            <Select
              aria-label="目标渠道伙伴" disabled={busy || hasPendingChange}
              showSearch
              optionFilterProp="label"
              placeholder="选择变更后的渠道伙伴或转为直客"
              value={toChannelId || undefined}
              onChange={(val) => setToChannelId(val)}
              className="w-full"
              options={[
                { value: '__direct__', label: '直客' },
                ...liveChannels.map((c) => ({
                  value: c.id,
                  label: `${c.name} · ${c.tier} · ${c.region}`,
                })),
              ]}
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-700">
              变更原因 <span className="text-[#DC2626]">*</span>
            </label>
            <textarea
              aria-label="变更原因" disabled={busy || hasPendingChange}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="填写变更原因"
              className="oa-input w-full resize-none text-xs leading-relaxed"
            />
          </div>

          {hasPendingChange && <div role="status" className="text-xs text-[#B45309]">已有渠道变更申请待审批</div>}
          {records.length > 0 && (
            <div className="border-t border-[#EDF2F7] pt-3">
              <div className="mb-2 flex items-center justify-between text-[11.5px] font-semibold text-slate-700">
                <span className="tabular-nums">渠道变更记录 · {records.length}</span>
              </div>
              <div className="divide-y divide-[#EDF2F7] rounded-lg border border-[#E2E8F0] bg-white">
                {records.map((rec) => (
                  <div key={rec.id} className="space-y-1.5 px-3 py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-[11.5px]">
                        <span className="truncate text-slate-500">{rec.fromChannelName}</span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-[#2356D8]" />
                        <span className="truncate font-semibold text-slate-900">{rec.toChannelName}</span>
                      </div>
                      <StatusBadge
                        value={
                          rec.status === 'APPROVED'
                            ? '已通过'
                            : rec.status === 'REJECTED'
                            ? '已驳回'
                            : '审批中'
                        }
                      />
                    </div>
                    <div className="text-[11px] text-slate-600">{rec.reason}</div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-400 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {rec.applicantName} · {rec.createdAt}
                        {rec.reviewedBy ? ` · 审批：${rec.reviewedBy}` : ''}
                      </span>
                      {rec.status === 'PENDING' && canApproveChange && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReview(rec.id, 'REJECTED')}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#DC2626] transition hover:bg-rose-100 disabled:opacity-45"
                          >
                            <XCircle className="h-3 w-3" />
                            {reviewingId === rec.id ? '处理中...' : '驳回'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReview(rec.id, 'APPROVED')}
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-[#0F8A5F] px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-[#0B714D] disabled:opacity-45"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            {reviewingId === rec.id ? '处理中...' : '通过并生效'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
