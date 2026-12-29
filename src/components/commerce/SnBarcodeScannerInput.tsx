import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  CornerDownLeft,
  Loader2,
  ScanBarcode,
  Trash2,
  X,
} from 'lucide-react';
import {
  parseSnCodes,
  validateOutboundSns,
  type ValidateOutboundSnsResult,
} from '@/services/api/commerceUpgrade.api';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface SnBarcodeScannerInputProps {
  contractId: string;
  value: string[];
  onChange: (nextSns: string[]) => void;
  expectedQty?: number;
  disabled?: boolean;
  placeholder?: string;
  compact?: boolean;
  onValidationChange?: (result: ValidateOutboundSnsResult) => void;
}

export const SnBarcodeScannerInput: React.FC<SnBarcodeScannerInputProps> = ({
  contractId,
  value,
  onChange,
  expectedQty,
  disabled = false,
  placeholder = '请用扫码枪连续扫码回车，或粘贴逗号/换行分隔的 SN 码',
  compact = false,
  onValidationChange,
}) => {
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchText, setBatchText] = useState('');
  const [recentDupes, setRecentDupes] = useState<string[]>([]);
  const [lastNotice, setLastNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [validation, setValidation] = useState<ValidateOutboundSnsResult>({
    valid: [],
    duplicatesInBatch: [],
    alreadyInAssets: [],
  });
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const batchRef = useRef<HTMLTextAreaElement | null>(null);
  const onValidationRef = useRef(onValidationChange);
  onValidationRef.current = onValidationChange;

  useEffect(() => {
    if (value.length === 0) {
      const empty = { valid: [], duplicatesInBatch: [], alreadyInAssets: [] };
      setValidation(empty);
      onValidationRef.current?.(empty);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setChecking(true);
      void validateOutboundSns({ contractId, snCodes: value }, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setValidation(res.data);
          onValidationRef.current?.(res.data);
        })
        .catch(() => {
          // 保持当前已录列表可继续编辑
        })
        .finally(() => {
          if (!controller.signal.aborted) setChecking(false);
        });
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [contractId, value]);

  const conflictSet = useMemo(
    () => new Set(validation.alreadyInAssets.map((s) => s.toUpperCase())),
    [validation.alreadyInAssets]
  );

  const recentDupeSet = useMemo(
    () => new Set(recentDupes.map((s) => s.toUpperCase())),
    [recentDupes]
  );

  const batchPreview = useMemo(() => {
    if (!batchText.trim()) return { uniqueNew: [] as string[], dupes: [] as string[] };
    const tokens = parseSnCodes(batchText);
    const seen = new Set(value.map((s) => s.toUpperCase()));
    const uniqueNew: string[] = [];
    const dupes: string[] = [];
    tokens.forEach((sn) => {
      const upper = sn.toUpperCase();
      if (seen.has(upper)) {
        dupes.push(sn);
      } else {
        seen.add(upper);
        uniqueNew.push(sn);
      }
    });
    return { uniqueNew, dupes };
  }, [batchText, value]);

  const appendTokens = (raw: string) => {
    const tokens = parseSnCodes(raw);
    if (tokens.length === 0) return;

    const existingUpper = new Set(value.map((s) => s.toUpperCase()));
    const added: string[] = [];
    const dupes: string[] = [];

    tokens.forEach((sn) => {
      const upper = sn.toUpperCase();
      if (existingUpper.has(upper)) {
        dupes.push(sn);
      } else {
        existingUpper.add(upper);
        added.push(sn);
      }
    });

    if (added.length > 0) {
      onChange([...value, ...added]);
    }

    if (dupes.length > 0) {
      setRecentDupes(dupes);
      setLastNotice({
        tone: 'warn',
        text: `已跳过重复 SN：${dupes.slice(0, 3).join('、')}${dupes.length > 3 ? ` 等 ${dupes.length} 条` : ''}`,
      });
    } else if (added.length > 0) {
      setRecentDupes([]);
      setLastNotice({
        tone: 'ok',
        text: `已录入 ${added.length} 条 SN`,
      });
    }
    setDraft('');
  };

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) {
      if (draft.trim()) {
        e.preventDefault();
        appendTokens(draft);
        window.requestAnimationFrame(() => inputRef.current?.focus());
      }
    } else if (e.key === 'Escape' && draft) {
      e.preventDefault();
      e.stopPropagation();
      setDraft('');
    } else if (e.key === 'Backspace' && !draft && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const handlePaste: React.ClipboardEventHandler<HTMLInputElement> = (e) => {
    const pasted = e.clipboardData.getData('text');
    if (pasted && /[\n,\s;；，]/.test(pasted)) {
      e.preventDefault();
      appendTokens(pasted);
    }
  };

  const handleImportBatch = () => {
    if (!batchText.trim()) return;
    appendTokens(batchText);
    setBatchText('');
    setBatchOpen(false);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  };

  const removeSn = (target: string) => {
    onChange(value.filter((s) => s !== target));
  };

  const removeConflicts = () => {
    onChange(value.filter((s) => !conflictSet.has(s.toUpperCase())));
    setLastNotice({ tone: 'ok', text: '已移除在库重复 SN' });
  };

  const count = value.length;
  const hasExpected = typeof expectedQty === 'number' && expectedQty > 0;
  const isExactMatch = hasExpected && count === expectedQty;
  const isOverExpected = hasExpected && count > expectedQty;
  const fillPct = hasExpected ? Math.min(100, Math.round((count / expectedQty) * 100)) : 0;

  return (
    <div className="space-y-2">
      {/* 顶栏：扫码就绪状态 + 数量计数 + 模式切换 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
          <ScanBarcode
            className={`h-3.5 w-3.5 transition-colors ${
              focused && !disabled ? 'text-[#2356D8]' : 'text-slate-500'
            }`}
          />
          <span>设备 SN 录入</span>
          {focused && !disabled && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-px text-[10px] font-medium text-[#0F8A5F] ring-1 ring-emerald-200/80">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" />
              扫码就绪
            </span>
          )}
          {checking && (
            <span className="inline-flex items-center gap-1 text-[11px] font-normal text-slate-400">
              <Loader2 className="h-3 w-3 animate-spin" />
              核验中
            </span>
          )}
        </span>

        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors ${
              isOverExpected
                ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                : isExactMatch
                ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
            }`}
          >
            {isExactMatch && <CheckCircle2 className="h-3 w-3" />}
            已录 {count}
            {hasExpected ? ` / 应发 ${expectedQty}` : ' 条'}
          </span>

          {!disabled && (
            <button
              type="button"
              aria-expanded={batchOpen}
              onClick={() => {
                setBatchOpen((v) => !v);
                if (!batchOpen) {
                  window.requestAnimationFrame(() => batchRef.current?.focus());
                }
              }}
              className={`inline-flex min-h-8 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition active:scale-[0.98] ${
                batchOpen
                  ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                  : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
              }`}
            >
              <ClipboardPaste className="h-3 w-3" />
              <span>批量粘贴</span>
            </button>
          )}

          {count > 0 && !disabled && (
            <button
              type="button"
              onClick={() => {
                onChange([]);
                setRecentDupes([]);
                setLastNotice(null);
              }}
              className="inline-flex min-h-8 items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626] active:scale-[0.98]"
            >
              <Trash2 className="h-3 w-3" />
              清空
            </button>
          )}
        </div>
      </div>

      {/* 应发数量进度微轨 */}
      {hasExpected && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
          <motion.div
            initial={false}
            animate={{ width: `${fillPct}%` }}
            transition={{ duration: 0.24, ease: EASE_OUT }}
            className={`h-full rounded-full ${
              isOverExpected
                ? 'bg-[#DC2626]'
                : isExactMatch
                ? 'bg-[#0F8A5F]'
                : 'bg-[#2356D8]'
            }`}
          />
        </div>
      )}

      {/* 扫码枪连续单行录入框 */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <input
            aria-label="录入设备 SN 码"
            ref={inputRef}
            type="text"
            disabled={disabled}
            value={draft}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={placeholder}
            className={`oa-input w-full pr-14 font-mono ${
              compact ? 'h-9 text-xs' : 'h-10 text-[13px] sm:h-9 sm:text-xs'
            }`}
          />
          {!disabled && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium transition sm:inline-flex ${
                draft.trim()
                  ? 'border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8]'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-slate-400'
              }`}
            >
              <CornerDownLeft className="h-2.5 w-2.5" />
              Enter
            </span>
          )}
        </div>
        <button
          type="button"
          disabled={disabled || !draft.trim()}
          onClick={() => {
            appendTokens(draft);
            inputRef.current?.focus();
          }}
          className={`oa-btn-subtle shrink-0 active:scale-[0.98] ${
            compact ? 'h-9 px-3 text-xs' : 'h-10 px-3.5 text-xs sm:h-9'
          }`}
        >
          录入
        </button>
      </div>

      {/* 批量粘贴多行导入区 */}
      <AnimatePresence initial={false}>
        {batchOpen && !disabled && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className="space-y-2 rounded-lg border border-[#DCE4F0] bg-[#FAFBFD] p-2.5">
              <textarea
                aria-label="批量录入设备 SN 码"
                ref={batchRef}
                rows={3}
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    inputRef.current?.focus();
                    setBatchOpen(false);
                  } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handleImportBatch();
                  }
                }}
                placeholder="粘贴多行、逗号或空格分隔的设备 SN 码，自动去重导入"
                className="oa-input min-h-[72px] resize-y font-mono text-xs leading-relaxed"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2 tabular-nums text-slate-500">
                  <span>
                    可新增{' '}
                    <strong className="text-[#1D46B8]">{batchPreview.uniqueNew.length}</strong> 条
                  </span>
                  {batchPreview.dupes.length > 0 && (
                    <span className="font-medium text-[#DC2626]">
                      重复 {batchPreview.dupes.length} 条将跳过
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setBatchText('');
                      inputRef.current?.focus();
                      setBatchOpen(false);
                    }}
                    className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={batchPreview.uniqueNew.length === 0}
                    onClick={handleImportBatch}
                    className="oa-btn-brand h-7 px-3 text-[11px] active:scale-[0.98]"
                  >
                    导入 {batchPreview.uniqueNew.length > 0 ? `${batchPreview.uniqueNew.length} 条` : ''}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 即时操作反馈 */}
      <AnimatePresence initial={false}>
        {lastNotice && (
          <motion.div
            role="status"
            key={lastNotice.text}
            initial={{ opacity: 0, y: -3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className={`flex items-center justify-between gap-2 text-[11px] font-medium ${
              lastNotice.tone === 'warn' ? 'text-[#B45309]' : 'text-[#0F8A5F]'
            }`}
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {lastNotice.tone === 'warn' ? (
                <AlertTriangle className="h-3 w-3 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3 w-3 shrink-0" />
              )}
              <span className="truncate">{lastNotice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setLastNotice(null);
                setRecentDupes([]);
              }}
              aria-label="关闭提示"
              className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3 w-3" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 在库重复 SN 红色告警条 + 一键剔除 */}
      <AnimatePresence initial={false}>
        {validation.alreadyInAssets.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span className="break-all">
                  {validation.alreadyInAssets.length} 条 SN 已在客户资产库：
                  {validation.alreadyInAssets.slice(0, 3).join('、')}
                  {validation.alreadyInAssets.length > 3 ? ' 等' : ''}
                </span>
              </span>
              {!disabled && (
                <button
                  type="button"
                  onClick={removeConflicts}
                  className="shrink-0 rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 transition hover:bg-rose-100/50 active:scale-[0.98]"
                >
                  一键剔除
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 超发数量提示 */}
      {isOverExpected && (
        <div className="flex items-center gap-1.5 rounded-lg bg-rose-50/70 px-2.5 py-1.5 text-[11.5px] font-medium text-[#DC2626] ring-1 ring-rose-200/80 tabular-nums">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>已超出应发数量 {count - (expectedQty || 0)} 条，请核对</span>
        </div>
      )}

      {/* 已录入 SN 标签落袋区 */}
      <AnimatePresence initial={false}>
        {count > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: EASE_OUT }}
            className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto border-t border-[#EDF2F7] pt-2.5"
          >
            <AnimatePresence initial={false}>
              {value.map((sn) => {
                const upper = sn.toUpperCase();
                const isConflict = conflictSet.has(upper);
                const isRecentDupe = recentDupeSet.has(upper);
                return (
                  <motion.span
                    key={sn}
                    layout
                    initial={{ opacity: 0, scale: 0.88, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.86 }}
                    transition={{ duration: 0.18, ease: EASE_OUT }}
                    className={`inline-flex max-w-full items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 transition-colors ${
                      isConflict
                        ? 'bg-rose-50 text-[#BE123C] ring-rose-300'
                        : isRecentDupe
                        ? 'bg-amber-50 text-[#B45309] ring-amber-300'
                        : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                    }`}
                  >
                    {isConflict && <AlertTriangle className="h-3 w-3 shrink-0" />}
                    <span className="break-all">{sn}</span>
                    {!disabled && (
                      <button
                        type="button"
                        aria-label={`移除 ${sn}`}
                        onClick={() => removeSn(sn)}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition hover:bg-black/10 active:scale-90"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </motion.span>
                );
              })}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
