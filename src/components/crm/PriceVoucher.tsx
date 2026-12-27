import { useEffect, useRef, useState } from 'react';
import { Download, Eye, Upload, X } from 'lucide-react';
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
        onChange={event => {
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
        className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-medium text-[#2356D8] transition hover:bg-[#E0E9FF] hover:text-[#1B44B0] disabled:opacity-50 sm:min-h-0 sm:rounded-none sm:bg-transparent sm:px-0 sm:py-0 sm:hover:bg-transparent"
        onClick={() => input.current?.click()}
      >
        <Upload className="h-3.5 w-3.5" />
        {file ? '更换批文' : '上传批文'}
      </button>
      {file && (
        <>
          <span className="min-w-0 flex-1 truncate text-xs text-slate-600" title={file.name}>{file.name}</span>
          <button
            type="button"
            aria-label="移除批文"
            disabled={disabled}
            onClick={() => onChange()}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-rose-50 hover:text-[#DC2626] sm:h-auto sm:w-auto sm:hover:bg-transparent"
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
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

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
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : '批文读取失败');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5 sm:items-end sm:gap-1">
      {vendorApprovalNo && <span className="break-all font-mono text-xs text-slate-700">{vendorApprovalNo}</span>}
      {busy ? <span role="status" className="text-xs text-slate-500">{voucher ? '读取中…' : '上传中…'}</span> : voucher ? (
        <div className="flex flex-wrap items-center gap-2 text-[#2356D8]">
          <button
            type="button"
            title={voucher.name}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-medium hover:bg-[#E0E9FF] hover:text-[#1B44B0] sm:min-h-0 sm:bg-transparent sm:p-0 sm:hover:bg-transparent"
            onClick={() => void read(false)}
          >
            <Eye className="h-3.5 w-3.5" />预览批文
          </button>
          <button
            type="button"
            aria-label="下载批文"
            title="下载批文"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DCE3EE] bg-white text-[#2356D8] hover:border-[#2356D8] sm:h-auto sm:w-auto sm:border-0 sm:bg-transparent"
            onClick={() => void read(true)}
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : saved ? <span className="text-xs text-[#0F8A5F]">已上传</span> : line.canUploadVoucher && paymentId && approvalId ? (
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:justify-end">
          <label className="text-xs text-slate-600">有效至 <input className="oa-input h-8 tabular-nums" type="date" value={validUntil} onChange={e => setValidUntil(e.target.value)} /></label>
          <PriceVoucherInput disabled={busy} onChange={upload} onError={setError} />
        </div>
      ) : !vendorApprovalNo ? '—' : null}
      {saved?.voucher?.validUntil && <span className="text-xs tabular-nums">有效至 {saved.voucher.validUntil}</span>}
      {error && <span className="max-w-full whitespace-normal text-xs text-[#DC2626] sm:max-w-44" role="alert">{error}</span>}
      {preview && voucher && (
        <Modal open title={voucher.name} onClose={() => setPreview('')} maxWidthClass="max-w-4xl">
          {voucher.contentType === 'application/pdf'
            ? <iframe title="原厂批文" src={preview} className="h-[65dvh] w-full border-0 sm:h-[65vh]" />
            : <img alt="原厂批文" src={preview} className="mx-auto max-h-[65dvh] max-w-full object-contain sm:max-h-[65vh]" />}
        </Modal>
      )}
    </div>
  );
}
