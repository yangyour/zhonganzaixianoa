import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BellRing, BookOpen, CheckCircle2, ChevronDown, Layers, Loader2, Play, ShieldCheck } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  simulateMonitorAlert,
  type SimulateMonitorAlertResult,
  type TicketRunbookItem,
} from '@/services/api/serviceTicket.api';
import { useOAStore } from '@/store/OAStoreContext';

export const TicketAlertBadges: React.FC<{ mergedAlertCount?: number; autoRecovered?: boolean }> = ({
  mergedAlertCount,
  autoRecovered,
}) => {
  const showMerged = (mergedAlertCount ?? 1) > 1;
  if (!showMerged && !autoRecovered) return null;
  return (
    <>
      {showMerged && (
        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200">
          <Layers className="h-3 w-3" />合并重复告警 x{mergedAlertCount}
        </span>
      )}
      {autoRecovered && (
        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200">
          <ShieldCheck className="h-3 w-3" />设备已恢复 · 待确认
        </span>
      )}
    </>
  );
};

interface TicketRunbookCardProps {
  mergedAlertCount?: number;
  lastAlertAt?: string;
  autoRecovered?: boolean;
  ticketStatus: string;
  runbooks?: TicketRunbookItem[];
  closing?: boolean;
  onQuickClose?: () => void;
}

export const TicketRunbookCard: React.FC<TicketRunbookCardProps> = ({
  mergedAlertCount,
  lastAlertAt,
  autoRecovered,
  ticketStatus,
  runbooks,
  closing = false,
  onQuickClose,
}) => {
  const [open, setOpen] = useState(true);
  const hasMerged = (mergedAlertCount ?? 1) > 1;
  const hasRunbooks = Boolean(runbooks && runbooks.length > 0);
  if (!hasMerged && !autoRecovered && !hasRunbooks) return null;

  return (
    <div className="space-y-2.5 text-xs">
      {(hasMerged || autoRecovered) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
            autoRecovered ? 'border-emerald-200 bg-emerald-50/70' : 'border-amber-200 bg-amber-50/60'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <TicketAlertBadges mergedAlertCount={mergedAlertCount} autoRecovered={autoRecovered} />
            {lastAlertAt && <span className="text-[11px] tabular-nums text-slate-500">最近上报 {lastAlertAt}</span>}
          </div>
          {autoRecovered && ticketStatus !== '完成' && onQuickClose && (
            <button
              type="button"
              disabled={closing}
              onClick={onQuickClose}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg bg-[#0F8A5F] px-3 text-[11px] font-semibold text-white transition hover:bg-[#0B6E4B] disabled:opacity-50"
            >
              {closing ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
              确认已恢复并结单
            </button>
          )}
        </div>
      )}

      {hasRunbooks && runbooks && (
        <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-[#F8FAFC]"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8]">
                <BookOpen className="h-3.5 w-3.5" />
              </span>
              <span className="font-semibold text-slate-900">同类故障排查步骤</span>
              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#2356D8]">
                {runbooks.length} 份
              </span>
            </div>
            <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          </button>
          <AnimatePresence initial={false}>
            {open && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden border-t border-[#EDF2F7]"
              >
                <div className="divide-y divide-[#EDF2F7] px-3.5 py-2.5">
                  {runbooks.map((rb, idx) => (
                    <div key={`${rb.title}-${idx}`} className="py-2 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {rb.brand && <VendorLogo brand={rb.brand} size="xs" variant="pill" />}
                          <span className="font-semibold text-slate-800">{rb.title}</span>
                        </div>
                        {rb.sourceRef && <span className="font-mono text-[10.5px] text-slate-400">{rb.sourceRef}</span>}
                      </div>
                      <ol className="mt-2 space-y-1.5 pl-1">
                        {rb.steps.map((step, sIdx) => (
                          <li key={sIdx} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-slate-600">
                            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#EEF3FF] text-[10px] font-bold tabular-nums text-[#2356D8]">
                              {sIdx + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};

const SIM_PRESETS = [
  { label: '深信服 AF 误拦风暴', snCode: '210235A1H1X17B000167', customerName: '深圳市思乐数据技术有限公司', vendorBrand: '深信服', alertCode: 'AF_IPS_DROP', severity: 'P1' as const, title: '边界 AF 防火墙 IPS 触发高频阻断告警' },
  { label: 'aTrust 并发会话告警', snCode: '20221109A0000743', customerName: '深圳迈瑞生物医疗电子股份有限公司', vendorBrand: '深信服', alertCode: 'ATRUST_SESS_HIGH', severity: 'P2' as const, title: 'aTrust 零信任网关并发会话超 90% 阈值' },
  { label: '长亭 WAF 双机抖动', snCode: 'CT-WAF-20250912', customerName: '广发证券股份有限公司', vendorBrand: '长亭', alertCode: 'WAF_VRRP_FLAP', severity: 'P2' as const, title: '互联网出口 WAF 双机心跳抖动主备切换' },
];

export const AlertStormSimulateModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSimulated: (result: SimulateMonitorAlertResult) => void;
}> = ({ open, onClose, onSimulated }) => {
  const { pushToast } = useOAStore();
  const [form, setForm] = useState({
    snCode: SIM_PRESETS[0].snCode,
    customerName: SIM_PRESETS[0].customerName,
    vendorBrand: SIM_PRESETS[0].vendorBrand,
    alertCode: SIM_PRESETS[0].alertCode,
    severity: 'P1' as 'P1' | 'P2' | 'P3' | 'P4',
    title: SIM_PRESETS[0].title,
  });
  const [pendingAction, setPendingAction] = useState<'resolve' | 'single' | 'burst' | null>(null);
  const [running, setRunning] = useState(false);
  const [lastResult, setLastResult] = useState<SimulateMonitorAlertResult | null>(null);

  const runAlert = async (status: 'firing' | 'resolved', burstCount = 1) => {
    setPendingAction(status === 'resolved' ? 'resolve' : burstCount === 1 ? 'single' : 'burst');
    setRunning(true);
    try {
      let res: SimulateMonitorAlertResult | null = null;
      for (let i = 0; i < burstCount; i += 1) {
        res = await simulateMonitorAlert({ ...form, status });
      }
      if (!res) return;
      setLastResult(res);
      onSimulated(res);
      const label =
        res.action === 'created'
          ? `已建主工单 ${res.ticketNo}`
          : res.action === 'merged'
          ? `已合并至 ${res.ticketNo}（累计 x${res.mergedAlertCount}）`
          : res.action === 'auto_recovered'
          ? `已标记 ${res.ticketNo} 设备恢复待确认`
          : '未命中活跃工单，已忽略恢复报文';
      pushToast(label, res.action === 'ignored_resolved' ? 'info' : 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '告警演练失败', 'warning');
    } finally {
      setPendingAction(null);
      setRunning(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!running) onClose(); }}
      title="告警收敛演练"
      icon={<BellRing className="h-4 w-4" />}
      tone="amber"
      maxWidthClass="max-w-xl"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" disabled={running} onClick={() => void runAlert('resolved', 1)} className="oa-btn-ghost h-8 px-3 text-xs text-[#0F8A5F]">{pendingAction === 'resolve' ? '发送中' : '发送恢复报文'}</button>
          <button type="button" disabled={running} onClick={() => void runAlert('firing', 1)} className="oa-btn-ghost h-8 px-3 text-xs">{pendingAction === 'single' ? '发送中' : '单次告警'}</button>
          <button type="button" disabled={running} onClick={() => void runAlert('firing', 5)} className="oa-btn-brand h-8 px-3.5 text-xs">
            {pendingAction === 'burst' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            连发 5 次测试合并
          </button>
        </div>
      }
    >
      <fieldset disabled={running} className="space-y-3.5 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {SIM_PRESETS.map((p) => (
            <button
              key={p.alertCode}
              type="button"
              aria-pressed={form.alertCode === p.alertCode}
              onClick={() => setForm({ snCode: p.snCode, customerName: p.customerName, vendorBrand: p.vendorBrand, alertCode: p.alertCode, severity: p.severity, title: p.title })}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                form.alertCode === p.alertCode ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]' : 'bg-[#F1F5F9] text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              <VendorLogo brand={p.vendorBrand} size="xs" />
              <span>{p.label}</span>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">设备 SN 码</label>
            <input aria-label="设备 SN 码" value={form.snCode} onChange={(e) => setForm({ ...form, snCode: e.target.value })} placeholder="设备 SN 码" className="oa-input h-8 font-mono text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">告警编码</label>
            <input aria-label="告警编码" value={form.alertCode} onChange={(e) => setForm({ ...form, alertCode: e.target.value })} placeholder="告警编码" className="oa-input h-8 font-mono text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">关联客户</label>
            <input aria-label="关联客户" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} placeholder="客户名称" className="oa-input h-8 text-xs" />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-500">告警级别</label>
            <select aria-label="告警级别" value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as 'P1' | 'P2' | 'P3' | 'P4' })} className="oa-input h-8 text-xs">
              <option value="P1">P1 紧急</option><option value="P2">P2 高优</option><option value="P3">P3 常规</option><option value="P4">P4 提示</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-slate-500">告警标题</label>
            <input aria-label="告警标题" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="告警标题" className="oa-input h-8 text-xs" />
          </div>
        </div>
        {lastResult && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-3 py-2 text-[11px] ring-1 ring-[#E2E8F0]">
            <span className="font-semibold text-slate-800">最近结果：{lastResult.ticketNo || '无匹配工单'}</span>
            <TicketAlertBadges mergedAlertCount={lastResult.mergedAlertCount} autoRecovered={lastResult.action === 'auto_recovered'} />
          </div>
        )}
      </fieldset>
    </Modal>
  );
};
