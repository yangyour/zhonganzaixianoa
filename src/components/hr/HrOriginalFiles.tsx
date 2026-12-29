import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, Loader2, Upload } from 'lucide-react';
import { isRemoteApiMode } from '@/services/api/auth.api';
import { API_BASE_URL, getAuthToken, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

interface Original {
  id: string;
  name: string;
  sizeBytes: number;
  uploadedAt: string;
  vendor?: string;
  certificateId?: string;
}

// One list per open drawer. A late response must never populate a different archive.
export function useHrOriginals(kind: 'candidates' | 'employees', id?: string) {
  const path = isRemoteApiMode() && id ? `/hr/${kind}/${encodeURIComponent(id)}/originals` : '';
  const [list, setList] = useState<{ path: string; files: Original[]; error?: boolean }>();
  const [revision, reload] = useState(0);
  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    setList(undefined);
    void request<Original[]>(path, { signal: abort.signal, cache: 'no-store' }).then(({ data }) => {
      if (!Array.isArray(data)) throw new Error();
      if (!abort.signal.aborted) setList({ path, files: data });
    }).catch(() => {
      if (!abort.signal.aborted) setList({ path, files: [], error: true });
    });
    return () => abort.abort();
  }, [path, revision]);

  return {
    path,
    list: list?.path === path ? list : undefined,
    retry: () => reload((value) => value + 1),
    add: (file: Original) => setList((prev) => prev?.path === path
      ? { path, files: [file, ...prev.files.filter((item) => item.id !== file.id)] }
      : prev),
  };
}

export const HrOriginalFiles: React.FC<{
  originals: ReturnType<typeof useHrOriginals>;
  editable: boolean;
  vendor?: string;
  certificateId?: string;
}> = ({ originals, editable, vendor, certificateId }) => {
  const { pushToast } = useOAStore();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState('');
  const { path, list } = originals;
  if (!path) return null;
  if (!list) return <span role="status" className="text-xs text-slate-500">正在读取原件…</span>;
  if (list.error) return (
    <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={originals.retry}>读取原件失败，重试</button>
  );
  const files = list.files.filter((file) => certificateId
    ? file.certificateId === certificateId
    : vendor ? file.vendor === vendor : !file.vendor && !file.certificateId);
  const label = vendor || certificateId ? '证书原件' : '简历原件';

  const upload = async (file: File) => {
    if (!file.size || file.size > 10 * 1024 * 1024) {
      pushToast('请选择 10 MB 以内的非空文件', 'warning');
      return;
    }
    const body = new FormData();
    body.append('file', file);
    if (vendor) body.append('vendor', vendor);
    if (certificateId) body.append('certificateId', certificateId);
    setBusy('upload');
    try {
      const { data } = await request<Original>(path, { method: 'POST', body, timeoutMs: 60000 });
      if (!data?.id || data.sizeBytes !== file.size) throw new Error();
      originals.add(data);
      pushToast('原件已归档', 'success');
    } catch (err) {
      if (err instanceof Error && err.message.includes('(400)')) {
        pushToast('请检查文件内容与格式', 'error');
      } else {
        pushToast('未确认原件归档，请刷新核对', 'error');
      }
    } finally {
      setBusy('');
    }
  };

  const download = async (file: Original) => {
    setBusy(file.id);
    const token = getAuthToken();
    try {
      if (!token) throw new Error();
      const res = await fetch(`${API_BASE_URL}${path}/${encodeURIComponent(file.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (!res.ok || !res.headers.get('Content-Disposition')?.startsWith('attachment')) throw new Error();
      const blob = await res.blob();
      if (getAuthToken() !== token || blob.size !== file.sizeBytes) throw new Error();
      const a = document.createElement('a');
      a.download = file.name;
      a.href = URL.createObjectURL(blob);
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch {
      pushToast('原件下载失败', 'error');
    } finally {
      setBusy('');
    }
  };

  if (!editable && !files.length) return null;
  return (
    <div className="mt-2 flex min-w-0 flex-col gap-2 text-xs sm:mt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3 sm:gap-y-1.5 sm:py-1">
      {editable && (
        <>
          <input
            aria-label={`选择${label}`}
            ref={input}
            className="hidden"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            aria-busy={busy === 'upload'}
            onClick={() => input.current?.click()}
            disabled={!!busy}
            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#9BB8FD] bg-[#F4F7FF] px-3 font-semibold text-[#2356D8] transition hover:bg-[#EEF3FF] hover:text-[#1B44B0] disabled:opacity-60 sm:h-auto sm:w-auto sm:border-0 sm:bg-transparent sm:px-0 sm:py-1 sm:font-medium"
            title="PDF、Word、PNG、JPG，最大 10 MB"
          >
            {busy === 'upload' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {busy === 'upload' ? '上传中' : `上传${label}`}
          </button>
        </>
      )}
      {files.map((file) => (
        <button
          type="button"
          key={file.id}
          aria-busy={busy === file.id}
          disabled={!!busy}
          onClick={() => download(file)}
          title={`${file.name} · ${file.uploadedAt.slice(0, 10)}`}
          aria-label={`下载${label} ${file.name}`}
          className="flex min-h-[38px] w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-1.5 text-left text-slate-700 transition hover:border-[#9BB8FD] hover:text-[#2356D8] disabled:opacity-60 sm:inline-flex sm:min-h-0 sm:w-auto sm:max-w-full sm:justify-start sm:gap-1 sm:border-0 sm:bg-transparent sm:px-0 sm:py-1 sm:text-slate-600"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 shrink-0 text-[#2356D8] sm:hidden" />
            <span className="hidden sm:inline-flex">
              {busy === file.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5 shrink-0" />
              )}
            </span>
            <span className="truncate font-medium sm:max-w-48 sm:font-normal">{file.name}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
            <span>{Math.ceil(file.sizeBytes / 1024)} KB</span>
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-white text-[#2356D8] ring-1 ring-inset ring-[#DCE3EE] sm:hidden">
              {busy === file.id ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
};
