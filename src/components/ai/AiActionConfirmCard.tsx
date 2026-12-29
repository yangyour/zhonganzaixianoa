import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, CheckCircle2, ClipboardCheck, Loader2, X } from 'lucide-react';
import { aiAssistantApi, type AiActionConfirmPayload } from '@/services/api/aiAssistant.api';

const FIELD_LABELS: Record<string, string> = {
  title: '事项标题',
  name: '名称',
  date: '日期',
  dueDate: '截止日期',
  customerShort: '关联客户',
  customerName: '客户名称',
  workType: '工作类型',
  workMode: '跟进方式',
  plan: '工作计划',
  result: '推进内容',
  content: '内容摘要',
  summary: '说明',
  remark: '补充备注',
  owner: '负责人',
  amount: '金额（元）',
};

const HIDDEN_KEYS = new Set(['id', 'tenantId', 'userId', 'auditId', 'actionId', 'targetMonth']);

interface EditableField {
  key: string;
  label: string;
  kind: 'date' | 'number' | 'textarea' | 'text';
}

function inferEditableFields(payload: Record<string, unknown>): EditableField[] {
  return Object.entries(payload || {})
    .filter(([key, val]) => !HIDDEN_KEYS.has(key) && (val === null || typeof val !== 'object'))
    .map(([key, val]) => {
      const strVal = val == null ? '' : String(val);
      const isDate = /date/i.test(key) || /^\d{4}-\d{2}-\d{2}$/.test(strVal.trim());
      const isNum = typeof val === 'number';
      const isLong = !isDate && !isNum && (key === 'result' || key === 'content' || key === 'remark' || strVal.length > 34);
      return {
        key,
        label: FIELD_LABELS[key] || key,
        kind: isDate ? 'date' : isNum ? 'number' : isLong ? 'textarea' : 'text',
      };
    });
}

interface AiActionConfirmCardProps {
  action: AiActionConfirmPayload;
  onSuccess?: (action: AiActionConfirmPayload, payload: Record<string, unknown>) => void;
  onError?: (message: string) => void;
}

export const AiActionConfirmCard: React.FC<AiActionConfirmCardProps> = ({
  action,
  onSuccess,
  onError,
}) => {
  const [values, setValues] = useState<Record<string, unknown>>(() => ({ ...(action.payload || {}) }));
  const [status, setStatus] = useState<'pending' | 'submitting' | 'executed' | 'dismissed'>('pending');
  const [errorMsg, setErrorMsg] = useState('');
  const [executedAt, setExecutedAt] = useState('');
  const lockRef = useRef(false);
  const fieldId = React.useId();

  const fields = useMemo(() => inferEditableFields(action.payload || {}), [action.payload]);

  const handleConfirm = async () => {
    if (lockRef.current || status === 'submitting' || status === 'executed') return;
    lockRef.current = true;
    setStatus('submitting');
    setErrorMsg('');
    try {
      const payload = { ...values };
      if (payload.date && action.endpoint.endsWith('/work-plans')) delete payload.targetMonth;
      await aiAssistantApi.executeConfirmedAiAction(action, payload);
      const now = new Date();
      setExecutedAt(`${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`);
      setStatus('executed');
      onSuccess?.(action, payload);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '执行失败，请检查内容后重试';
      setErrorMsg(msg);
      setStatus('pending');
      lockRef.current = false;
      onError?.(msg);
    }
  };

  if (status === 'dismissed') {
    return (
      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2 text-[11.5px] text-slate-400">
        <span className="truncate">已跳过「{action.title}」</span>
        <button type="button" onClick={() => setStatus('pending')} className="shrink-0 font-semibold text-[#2356D8] hover:underline">
          恢复确认
        </button>
      </div>
    );
  }

  const isLocked = status === 'submitting' || status === 'executed';

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className={`mt-3 overflow-hidden rounded-xl border bg-white transition-colors ${
        status === 'executed' ? 'border-emerald-200/90' : 'border-[#C7D8FE] shadow-[0_2px_10px_rgba(35,86,216,0.06)]'
      }`}
    >
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5 ${
          status === 'executed' ? 'border-emerald-100 bg-emerald-50/45' : 'border-[#E6EEFE] bg-[#F5F8FF]'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
              status === 'executed' ? 'bg-emerald-100 text-[#0F8A5F]' : 'bg-[#2356D8] text-white'
            }`}
          >
            {status === 'executed' ? <CheckCircle2 className="h-3.5 w-3.5" /> : <ClipboardCheck className="h-3.5 w-3.5" />}
          </span>
          <span className="truncate text-xs font-bold text-slate-900">{action.title}</span>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
            status === 'executed'
              ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200'
              : 'bg-amber-50 text-[#D97706] ring-1 ring-inset ring-amber-200/80'
          }`}
        >
          {status === 'executed' ? (
            <>
              <Check className="h-3 w-3" />
              <span className="tabular-nums">已执行 {executedAt}</span>
            </>
          ) : (
            <span>待您确认</span>
          )}
        </span>
      </div>

      <div className="space-y-3 px-3.5 py-3 text-xs">
        {action.summary && <p className="text-[11.5px] leading-relaxed text-slate-500">{action.summary}</p>}

        {fields.length > 0 &&
          (status === 'executed' ? (
            <dl className="grid [overflow-wrap:anywhere] grid-cols-1 gap-2 rounded-lg border border-emerald-100/90 bg-emerald-50/25 px-3 py-2.5 sm:grid-cols-2">
              {fields.map((field) => {
                const rawVal = values[field.key];
                const strVal = rawVal == null || rawVal === '' ? '—' : String(rawVal);
                const spanFull = field.kind === 'textarea' || field.key === 'title';
                return (
                  <div key={field.key} className={spanFull ? 'sm:col-span-2' : ''}>
                    <dt className="text-[10.5px] font-medium text-slate-400">{field.label}</dt>
                    <dd
                      className={`mt-0.5 text-xs font-medium text-slate-800 ${
                        field.kind === 'date' || field.kind === 'number' ? 'tabular-nums' : ''
                      }`}
                    >
                      {strVal}
                    </dd>
                  </div>
                );
              })}
            </dl>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {fields.map((field) => {
                const rawVal = values[field.key];
                const strVal = rawVal == null ? '' : String(rawVal);
                const spanFull = field.kind === 'textarea' || field.key === 'title';
                return (
                  <div key={field.key} className={spanFull ? 'sm:col-span-2' : ''}>
                    <label htmlFor={`${fieldId}-${field.key}`} className="mb-1 block text-xs font-medium text-slate-600">{field.label}</label>
                    {field.kind === 'textarea' ? (
                      <textarea
                        rows={3}
                        id={`${fieldId}-${field.key}`}
                        disabled={isLocked}
                        value={strVal}
                        onChange={(e) => setValues((prev) => ({ ...prev, [field.key]: e.target.value }))}
                        className="oa-input min-h-20 resize-y py-1.5 text-xs disabled:bg-[#F8FAFC] disabled:text-slate-500"
                      />
                    ) : (
                      <input
                        type={field.kind === 'date' ? 'date' : field.kind === 'number' ? 'number' : 'text'}
                        id={`${fieldId}-${field.key}`}
                        disabled={isLocked}
                        value={strVal}
                        onChange={(e) =>
                          setValues((prev) => ({
                            ...prev,
                            [field.key]: field.kind === 'number' ? Number(e.target.value) : e.target.value,
                          }))
                        }
                        className={`oa-input h-8 py-1 text-xs disabled:bg-[#F8FAFC] disabled:text-slate-500 ${
                          field.kind === 'date' || field.kind === 'number' ? 'tabular-nums' : ''
                        }`}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ))}

        {errorMsg && (
          <div role="alert" className="rounded-lg bg-rose-50 px-3 py-1.5 text-[11.5px] font-medium text-[#DC2626]">{errorMsg}</div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#EDF2F7] pt-2.5">
          {status !== 'executed' ? (
            <>
              <button type="button" disabled={status === 'submitting'} onClick={() => setStatus('dismissed')} className="oa-btn-ghost h-8 px-2.5 text-[11.5px]">
                <X className="h-3.5 w-3.5" />
                暂不执行
              </button>
              <button type="button" disabled={status === 'submitting'} onClick={() => void handleConfirm()} className="oa-btn-brand h-8 px-3.5 text-[11.5px] disabled:opacity-60">
                {status === 'submitting' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    执行中...
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    确认执行
                  </>
                )}
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#0F8A5F]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              操作已完成并记录采纳
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
};
