import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, CalendarClock, CheckCircle2, ClipboardCheck, Loader2, Send, ShieldAlert, ShieldCheck,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  getProjectsTruthfulnessAudit, submitProjectCoachReview, type DealTruthAuditItem,
} from '@/services/api/salesUpgrade.api';
import { useOAStore } from '@/store/OAStoreContext';
import { getTodayStr } from '@/utils/date';

export interface DealTruthRiskBadgesProps {
  audit?: DealTruthAuditItem | null;
  maxBadges?: number;
  compact?: boolean;
  className?: string;
}

export const DealTruthRiskBadges: React.FC<DealTruthRiskBadgesProps> = ({
  audit, maxBadges = 2, compact = false, className = '',
}) => {
  if (!audit || audit.signals.length === 0) return null;
  const shown = audit.signals.slice(0, maxBadges);
  const remain = audit.signals.length - shown.length;

  return (
    <span className={`inline-flex flex-wrap items-center gap-1 tabular-nums ${className}`}>
      {shown.map((sig) => {
        const isHigh = sig.severity === 'high';
        return (
          <span
            key={sig.code}
            title={sig.evidence}
            className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-full font-semibold ring-1 ring-inset ${
              compact ? 'px-1.5 py-[1px] text-[9.5px]' : 'px-1.5 py-0.5 text-[10px]'
            } ${isHigh ? 'bg-rose-50 text-[#BE123C] ring-rose-200/85' : 'bg-amber-50 text-[#B45309] ring-amber-200/85'}`}
          >
            {isHigh ? <ShieldAlert className="h-2.5 w-2.5 shrink-0" /> : <AlertTriangle className="h-2.5 w-2.5 shrink-0" />}
            <span>{sig.label}</span>
          </span>
        );
      })}
      {remain > 0 && (
        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-500">+{remain}</span>
      )}
    </span>
  );
};

export interface DealTruthCoachPanelProps {
  projectId: string;
  projectName?: string;
  salesOwner?: string;
  /** 可透传已批量拉取的核验数据，避免重复请求；不传时内部按 projectId 自动拉取 */
  audit?: DealTruthAuditItem | null;
  compact?: boolean;
  onReviewed?: (result: { projectId: string; dismissedSignalCode?: string; actionTitle?: string }) => void;
  onNotify?: (message: string, tone?: 'success' | 'warning' | 'info') => void;
  className?: string;
}

const defaultDueDate = () => getTodayStr(new Date(Date.now() + 2 * 86_400_000));

export const DealTruthCoachPanel: React.FC<DealTruthCoachPanelProps> = ({
  projectId, salesOwner, audit: externalAudit, compact = false, onReviewed, onNotify, className = '',
}) => {
  const { projects } = useOAStore();
  const [fetchedAudit, setFetchedAudit] = useState<DealTruthAuditItem | null>(null);
  const [loading, setLoading] = useState(externalAudit === undefined);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [dismissedCodes, setDismissedCodes] = useState<string[]>([]);
  const [dispatchedActions, setDispatchedActions] = useState<string[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState<string>(defaultDueDate);
  const [managerNote, setManagerNote] = useState('');
  const [showNoteInput, setShowNoteInput] = useState(false);

  useEffect(() => {
    setDismissedCodes([]);
    setDispatchedActions([]);
    setManagerNote('');
    setShowNoteInput(false);
    setDueDate(defaultDueDate());
  }, [projectId]);

  useEffect(() => {
    setLoadFailed(false);
    if (externalAudit !== undefined) {
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    void getProjectsTruthfulnessAudit({ projects }, ctrl.signal)
      .then((map) => { if (!ctrl.signal.aborted) setFetchedAudit(map[projectId] || null); })
      .catch(() => { if (!ctrl.signal.aborted) setLoadFailed(true); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [externalAudit, projectId, projects, retry]);

  const rawAudit = externalAudit !== undefined ? externalAudit : fetchedAudit;
  const activeSignals = (rawAudit?.signals || []).filter((s) => !dismissedCodes.includes(s.code));
  const coachActions = (rawAudit?.coachActions || []).slice(0, 3);
  const truthScore = rawAudit?.truthScore ?? 100;
  const slipCount = rawAudit?.slipCount ?? 0;

  const scoreTone =
    truthScore >= 80
      ? { text: 'text-[#0F8A5F]', bar: 'bg-[#0F8A5F]', statusLabel: '无风险' }
      : truthScore >= 60
      ? { text: 'text-[#D97706]', bar: 'bg-[#D97706]', statusLabel: '中风险' }
      : { text: 'text-[#DC2626]', bar: 'bg-[#DC2626]', statusLabel: '高风险' };

  const handleDispatchPlan = async (actionTitle: string) => {
    if (busyKey) return;
    setBusyKey(`plan:${actionTitle}`);
    try {
      await submitProjectCoachReview(projectId, {
        actionTitle,
        dueDate: dueDate || defaultDueDate(),
        managerNote: managerNote.trim() || undefined,
      });
      setDispatchedActions((prev) => (prev.includes(actionTitle) ? prev : [...prev, actionTitle]));
      onReviewed?.({ projectId, actionTitle });
      onNotify?.(salesOwner ? `已给 ${salesOwner} 派发整改工作计划` : '整改工作计划已派发', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '派发计划失败', 'warning');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDismissSignal = async (signalCode: string, label: string) => {
    if (busyKey) return;
    setBusyKey(`dismiss:${signalCode}`);
    try {
      await submitProjectCoachReview(projectId, {
        dismissSignalCode: signalCode,
        managerNote: managerNote.trim() || `已核实忽略「${label}」`,
      });
      setDismissedCodes((prev) => (prev.includes(signalCode) ? prev : [...prev, signalCode]));
      onReviewed?.({ projectId, dismissedSignalCode: signalCode });
      onNotify?.(`已核实并标记忽略「${label}」`, 'info');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '操作失败', 'warning');
    } finally {
      setBusyKey(null);
    }
  };

  const cardShellCls = compact
    ? 'bg-[#F8FAFF]'
    : 'overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]';

  if (loading) {
    return (
      <div className={`space-y-2.5 p-3.5 ${cardShellCls} ${className}`} aria-busy="true">
        <span className="oa-skeleton block h-5 w-44 rounded" />
        <span className="oa-skeleton block h-14 w-full rounded-lg" />
      </div>
    );
  }

  if (loadFailed) return (
    <div role="alert" className="flex items-center justify-between gap-2 px-4 py-3 text-xs text-slate-600">
      商机核实记录读取失败
      <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => setRetry((v) => v + 1)}>重试</button>
    </div>
  );

  if (!rawAudit) {
    return (
      <div className={`flex items-center gap-2 text-xs text-slate-500 ${compact ? 'px-3.5 py-2.5 bg-[#F8FAFF]' : 'px-4 py-3 ' + cardShellCls} ${className}`}>
        <ShieldCheck className="h-4 w-4 shrink-0 text-[#0F8A5F]" />
        <span>当前商机暂无待核实异常项</span>
      </div>
    );
  }

  return (
    <div className={`divide-y divide-[#EDF2F7] text-xs tabular-nums ${cardShellCls} ${className}`}>
      <div className={`flex flex-wrap items-center justify-between gap-2.5 ${compact ? 'px-4 py-2.5' : 'bg-[#FAFBFD] px-4 py-3'}`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[11px] font-medium text-slate-500">赢单健康分</span>
            <span className={`text-lg font-bold leading-none ${scoreTone.text}`}>{truthScore}</span>
            <span className="text-[10.5px] text-slate-400">/ 100</span>
          </div>
          <div className="hidden h-1.5 w-20 overflow-hidden rounded-full bg-[#E8EEF5] sm:block">
            <div className={`h-full rounded-full transition-all duration-300 ${scoreTone.bar}`} style={{ width: `${Math.min(100, Math.max(0, truthScore))}%` }} />
          </div>
          <StatusBadge value={scoreTone.statusLabel} />
          {slipCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-rose-200/80">
              <CalendarClock className="h-3 w-3" />滑坡 x{slipCount}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
            <span>整改截止</span>
            <input aria-label="整改截止日" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="oa-input h-7 w-[124px] px-2 py-0 text-[11px] tabular-nums" />
          </label>
          <button type="button" aria-expanded={showNoteInput} onClick={() => setShowNoteInput((v) => !v)} className="oa-btn-ghost h-7 px-2 text-[11px]">
            {showNoteInput ? '收起批注' : '主管批注'}
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {showNoteInput && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden"
          >
            <div className="px-4 py-2.5">
              <input
                value={managerNote}
                onChange={(e) => setManagerNote(e.target.value)}
                aria-label="核实意见" placeholder="填写核实意见或督办要求"
                className="oa-input h-8 text-xs"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="px-4 py-2.5">
        {activeSignals.length === 0 ? (
          <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#0F8A5F]">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>客观推进记录正常，当前无待核实风险信号</span>
          </div>
        ) : (
          <div className="divide-y divide-[#EDF2F7]">
            {activeSignals.map((sig) => {
              const isHigh = sig.severity === 'high';
              const isDismissing = busyKey === `dismiss:${sig.code}`;
              return (
                <div key={sig.code} className="flex flex-col gap-1.5 py-2 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {isHigh ? <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#DC2626]" /> : <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />}
                      <span className={`font-semibold ${isHigh ? 'text-[#BE123C]' : 'text-[#B45309]'}`}>{sig.label}</span>
                    </div>
                    <p className="mt-0.5 pl-5 text-[11px] leading-relaxed text-slate-600">{sig.evidence}</p>
                  </div>
                  <button
                    type="button" disabled={Boolean(busyKey)}
                    onClick={() => void handleDismissSignal(sig.code, sig.label)}
                    className="oa-btn-ghost h-7 shrink-0 self-end px-2 text-[11px] text-slate-500 hover:text-slate-800 sm:self-center"
                  >
                    {isDismissing ? <Loader2 className="h-3 w-3 animate-spin" /> : '已核实忽略'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {coachActions.length > 0 && (
        <div className="space-y-1.5 px-4 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
            <ClipboardCheck className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>下一步行动建议</span>
            {salesOwner && <span className="font-normal text-slate-400">· 责任人 {salesOwner}</span>}
          </div>
          <div className="divide-y divide-[#EDF2F7]">
            {coachActions.map((action, idx) => {
              const dispatched = dispatchedActions.includes(action);
              const isDispatching = busyKey === `plan:${action}`;
              return (
                <div key={`${idx}-${action}`} className="flex flex-col gap-2 py-2 first:pt-1 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EEF3FF] text-[10px] font-bold text-[#1D46B8]">{idx + 1}</span>
                    <span className="text-[11.5px] leading-relaxed text-slate-700">{action}</span>
                  </div>
                  <button
                    type="button" disabled={dispatched || Boolean(busyKey)}
                    onClick={() => void handleDispatchPlan(action)}
                    className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 self-end rounded-lg px-2.5 text-[11px] font-semibold transition active:scale-[0.98] sm:self-center ${
                      dispatched ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200' : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#2356D8] hover:text-white'
                    }`}
                  >
                    {isDispatching ? <Loader2 className="h-3 w-3 animate-spin" /> : dispatched ? <CheckCircle2 className="h-3 w-3" /> : <Send className="h-3 w-3" />}
                    {dispatched ? '已派发计划' : '派发整改计划'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
