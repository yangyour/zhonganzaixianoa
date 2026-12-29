import { useEffect, useRef, useState } from 'react';
import { Download, Eye, Loader2, Upload, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import {
  readPriceVoucher,
  uploadPriceVoucher,
  type PriceVoucher,
  type QuotedPayment,
} from '@/services/api/pricing.api';

interface InputProps {
  file?: File;
  disabled: boolean;
  onChange: (file?: File) => void;
  onError: (message: string) => void;
}

export function PriceVoucherInput({ file, disabled, onChange, onError }: InputProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        className="hidden"
        type="file"
        aria-label="原厂批文扫描件"
        accept="image/png,image/jpeg,application/pdf"
        disabled={disabled}
        onChange={(event) => {
          const selected = event.target.files?.[0];
          event.target.value = '';
          if (!selected) return;
          if (!selected.size || selected.size > 32 * 1024 * 1024) {
            onError('请选择 32 MB 以内的非空批文');
          } else if (!/[.](png|jpe?g|pdf)$/i.test(selected.name)) {
            onError('请选择 PNG、JPEG 或 PDF 批文');
          } else {
            onChange(selected);
          }
        }}
      />
      <button
        type="button"
        disabled={disabled}
        className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold text-[#2356D8] transition hover:bg-[#E0E9FF] hover:text-[#1B44B0] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:rounded-md sm:bg-[#EEF3FF]/70 sm:px-2 sm:py-0.5"
        onClick={() => input.current?.click()}
      >
        <Upload className="h-3.5 w-3.5" />
        {file ? '更换批文' : '上传批文'}
      </button>
      {file && (
        <>
          <span className="min-w-0 flex-1 truncate text-xs text-slate-600" title={file.name}>
            {file.name}
          </span>
          <button
            type="button"
            aria-label="移除批文"
            disabled={disabled}
            onClick={() => onChange()}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-rose-50 hover:text-[#DC2626] active:scale-[0.96] sm:h-6 sm:w-6"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </>
  );
}

export function PriceVoucherCell({ line }: { line: QuotedPayment }) {
  const { approvalId, paymentId, vendorApprovalNo } = line;
  const [saved, setSaved] = useState<{ voucher?: PriceVoucher }>();
  const [validUntil, setValidUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState('');
  const active = useRef<AbortController | null>(null);
  const voucher = line.voucher ?? saved?.voucher;

  useEffect(() => () => active.current?.abort(), []);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview]
  );

  const upload = async (file?: File) => {
    if (!file || !approvalId || !paymentId || busy) return;
    setBusy(true);
    setError('');
    try {
      setSaved(await uploadPriceVoucher(approvalId, paymentId, file, validUntil));
    } catch (err) {
      setError(err instanceof Error ? err.message : '批文上传失败');
    } finally {
      setBusy(false);
    }
  };

  const read = async (download: boolean) => {
    if (!voucher || !approvalId || !paymentId || busy) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError('');
    try {
      const blob = await readPriceVoucher(approvalId, paymentId, voucher, controller.signal);
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(blob);
      if (download) {
        const link = document.createElement('a');
        link.href = url;
        link.download = voucher.name;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      } else {
        setPreview(url);
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : '批文读取失败');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end sm:gap-1">
      {vendorApprovalNo && (
        <span className="break-all font-mono text-xs tabular-nums text-slate-700">
          {vendorApprovalNo}
        </span>
      )}
      {busy ? (
        <span role="status" className="inline-flex items-center gap-1 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" />
          {voucher ? '读取中…' : '上传中…'}
        </span>
      ) : voucher ? (
        <div className="flex max-w-full flex-wrap items-center gap-1.5 text-[#2356D8]">
          <button
            type="button"
            title={voucher.name}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold text-[#1D46B8] transition hover:bg-[#2356D8] hover:text-white active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 sm:min-h-0 sm:rounded-md sm:px-2 sm:py-0.5"
            onClick={() => void read(false)}
          >
            <Eye className="h-3.5 w-3.5" />
            预览批文
          </button>
          <button
            type="button"
            aria-label="下载批文"
            title="下载批文"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3EE] bg-white text-[#2356D8] transition hover:border-[#2356D8] hover:bg-[#EEF3FF] active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 sm:h-6 sm:w-6 sm:rounded-md"
            onClick={() => void read(true)}
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : saved ? (
        <span className="text-xs font-medium text-[#0F8A5F]">已上传</span>
      ) : line.canUploadVoucher && paymentId && approvalId ? (
        <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5 sm:w-auto sm:justify-end">
          <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
            <span>有效至</span>
            <input
              className="oa-input h-7 w-[124px] px-2 text-[11px] tabular-nums"
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
            />
          </label>
          <PriceVoucherInput disabled={busy} onChange={upload} onError={setError} />
        </div>
      ) : !vendorApprovalNo ? (
        <span className="text-slate-400">—</span>
      ) : null}
      {saved?.voucher?.validUntil && (
        <span className="text-[11px] tabular-nums text-slate-500">
          有效至 {saved.voucher.validUntil}
        </span>
      )}
      {error && (
        <span className="max-w-full whitespace-normal text-xs text-[#DC2626] sm:max-w-44" role="alert">
          {error}
        </span>
      )}
      {preview && voucher && (
        <Modal
          open
          title={voucher.name}
          onClose={() => setPreview('')}
          maxWidthClass="max-w-4xl"
          footer={
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void read(true)}
                className="oa-btn-ghost h-8 px-3 text-xs active:scale-[0.98]"
              >
                <Download className="h-3.5 w-3.5 text-[#2356D8]" />
                {busy ? '下载中…' : '下载原件'}
              </button>
              <button
                type="button"
                onClick={() => setPreview('')}
                className="oa-btn-brand h-8 px-3.5 text-xs active:scale-[0.98]"
              >
                关闭
              </button>
            </div>
          }
        >
          {error && <p className="mb-3 break-words text-xs text-[#DC2626]" role="alert">{error}</p>}
          <div className="overflow-hidden rounded-lg border border-[#E2E8F0] bg-[#F7F9FC]">
            {voucher.contentType === 'application/pdf' ? (
              <iframe title="原厂批文" src={preview} className="h-[65dvh] w-full border-0 sm:h-[65vh]" />
            ) : (
              <img
                alt={voucher.name}
                src={preview}
                onError={() => setError('批文预览失败，请下载原件查看')}
                className="mx-auto max-h-[65dvh] max-w-full object-contain p-2 sm:max-h-[65vh]"
              />
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
