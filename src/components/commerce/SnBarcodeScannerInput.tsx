import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ScanBarcode,
  Trash2,
  X,
} from 'lucide-react';
import {
  parseSnCodes,
  validateOutboundSns,
  type ValidateOutboundSnsResult,
} from '@/services/api/commerceUpgrade.api';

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
  const [lastNotice, setLastNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [validation, setValidation] = useState<ValidateOutboundSnsResult>({
    valid: [],
    duplicatesInBatch: [],
    alreadyInAssets: [],
  });
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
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
          // 校验失败时保持可继续录入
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
      setLastNotice({
        tone: 'warn',
        text: `已自动拦截重复 SN：${dupes.slice(0, 3).join('、')}${dupes.length > 3 ? ` 等 ${dupes.length} 条` : ''}`,
      });
    } else if (added.length > 0) {
      setLastNotice({
        tone: 'ok',
        text: `已录入 ${added.length} 条 SN`,
      });
    }
    setDraft('');
  };

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      if (draft.trim()) {
        e.preventDefault();
        appendTokens(draft);
        window.requestAnimationFrame(() => inputRef.current?.focus());
      }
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

  const removeSn = (target: string) => {
    onChange(value.filter((s) => s !== target));
  };

  const removeConflicts = () => {
    onChange(value.filter((s) => !conflictSet.has(s.toUpperCase())));
    setLastNotice({ tone: 'ok', text: '已剔除资产台账已存在的 SN' });
  };

  const count = value.length;
  const hasExpected = typeof expectedQty === 'number' && expectedQty > 0;
  const isExactMatch = hasExpected && count === expectedQty;
  const isOverExpected = hasExpected && count > expectedQty;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
          <ScanBarcode className="h-3.5 w-3.5 text-[#2356D8]" />
          <span>设备 SN 扫码连录</span>
          {checking && <span className="text-[11px] text-slate-400">校验中...</span>}
        </span>

        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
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
          {count > 0 && !disabled && (
            <button
              type="button"
              onClick={() => {
                onChange([]);
                setLastNotice(null);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 transition hover:text-[#DC2626]"
            >
              <Trash2 className="h-3 w-3" />
              清空
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <input
            ref={inputRef}
            type="text"
            disabled={disabled}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={placeholder}
            className={`oa-input w-full font-mono ${
              compact ? 'h-9 text-xs' : 'h-10 text-[13px] sm:h-9 sm:text-xs'
            }`}
          />
        </div>
        <button
          type="button"
          disabled={disabled || !draft.trim()}
          onClick={() => {
            appendTokens(draft);
            inputRef.current?.focus();
          }}
          className={`oa-btn-subtle shrink-0 ${compact ? 'h-9 px-2.5 text-xs' : 'h-10 px-3 text-xs sm:h-9'}`}
        >
          录入
        </button>
      </div>

      {lastNotice && (
        <div
          className={`text-[11px] font-medium ${
            lastNotice.tone === 'warn' ? 'text-[#D97706]' : 'text-[#0F8A5F]'
          }`}
        >
          {lastNotice.text}
        </div>
      )}

      {validation.alreadyInAssets.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {validation.alreadyInAssets.length} 条 SN 已存在于客户资产库：
              {validation.alreadyInAssets.slice(0, 3).join('、')}
            </span>
          </span>
          {!disabled && (
            <button
              type="button"
              onClick={removeConflicts}
              className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 hover:bg-rose-100/50"
            >
              一键剔除
            </button>
          )}
        </div>
      )}

      {isOverExpected && (
        <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#DC2626]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          当前录入数量超出应发数量 {count - (expectedQty || 0)} 条，请核对后再提交
        </div>
      )}

      {count > 0 && (
        <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto border-t border-[#EDF2F7] pt-2">
          {value.map((sn) => {
            const isConflict = conflictSet.has(sn.toUpperCase());
            return (
              <span
                key={sn}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold ring-1 ${
                  isConflict
                    ? 'bg-rose-50 text-[#BE123C] ring-rose-200'
                    : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                }`}
              >
                <span>{sn}</span>
                {!disabled && (
                  <button
                    type="button"
                    aria-label={`移除 ${sn}`}
                    onClick={() => removeSn(sn)}
                    className="rounded p-0.5 hover:bg-black/5"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};
