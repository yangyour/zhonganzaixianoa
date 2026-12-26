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
        className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#2356D8] hover:text-[#1B44B0] disabled:opacity-50"
        onClick={() => input.current?.click()}
      >
        <Upload className="h-3.5 w-3.5" />
        {file ? '更换批文' : '上传批文'}
      </button>
      {file && (
        <>
          <span className="truncate text-slate-600" title={file.name}>{file.name}</span>
          <button type="button" aria-label="移除批文" disabled={disabled} onClick={() => onChange()}>
            <X className="h-3.5 w-3.5 text-slate-500 hover:text-[#DC2626]" />
          </button>
        </>
      )}
    </>
  );
}

export function PriceVoucherCell({ line }: { line: QuotedPayment }) {
  const { approvalId, paymentId, vendorApprovalNo } = line;
  const [saved, setSaved] = useState<{ voucher?: PriceVoucher }>();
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
      setSaved(await uploadPriceVoucher(approvalId, paymentId, file));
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
    <div className="flex flex-col items-end gap-1">
      {vendorApprovalNo && <span className="font-mono text-slate-700">{vendorApprovalNo}</span>}
      {busy ? <span role="status" className="text-slate-500">{voucher ? '读取中…' : '上传中…'}</span> : voucher ? (
        <div className="flex items-center gap-2 text-[#2356D8]">
          <button type="button" title={voucher.name} className="inline-flex items-center gap-1 hover:text-[#1B44B0]" onClick={() => void read(false)}>
            <Eye className="h-3.5 w-3.5" />预览批文
          </button>
          <button type="button" aria-label="下载批文" title="下载批文" onClick={() => void read(true)}>
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : saved ? <span className="text-[#0F8A5F]">已上传</span> : line.canUploadVoucher && paymentId && approvalId ? (
        <PriceVoucherInput disabled={busy} onChange={upload} onError={setError} />
      ) : !vendorApprovalNo ? '—' : null}
      {error && <span className="max-w-44 whitespace-normal text-[#DC2626]" role="alert">{error}</span>}
      {preview && voucher && (
        <Modal open title={voucher.name} onClose={() => setPreview('')} maxWidthClass="max-w-4xl">
          {voucher.contentType === 'application/pdf'
            ? <iframe title="原厂批文" src={preview} className="h-[65vh] w-full border-0" />
            : <img alt="原厂批文" src={preview} className="mx-auto max-h-[65vh] max-w-full object-contain" />}
        </Modal>
      )}
    </div>
  );
}
