import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Upload } from 'lucide-react';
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
  if (!list) return <span className="text-xs text-slate-500">正在读取原件…</span>;
  if (list.error) return (
    <button type="button" className="text-xs text-[#2356D8]" onClick={originals.retry}>读取原件失败，重试</button>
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
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-1 text-xs">
      {editable && <>
        <input ref={input} className="hidden" type="file" accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void upload(file);
          }} />
        <button type="button" onClick={() => input.current?.click()} disabled={!!busy}
          className="inline-flex items-center gap-1 py-1 font-medium text-[#2356D8] transition hover:text-[#1B44B0] disabled:opacity-60"
          title="PDF、Word、PNG、JPG，最大 10 MB">
          {busy === 'upload' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
          {busy === 'upload' ? '上传中' : `上传${label}`}
        </button>
      </>}
      {files.map((file) => (
        <button type="button" key={file.id} disabled={!!busy} onClick={() => download(file)}
          title={`${file.name} · ${file.uploadedAt.slice(0, 10)}`} aria-label={`下载${label} ${file.name}`}
          className="inline-flex min-w-0 max-w-full items-center gap-1 py-1 text-slate-600 transition hover:text-[#2356D8] disabled:opacity-60">
          {busy === file.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5 shrink-0" />}
          <span className="max-w-48 truncate">{file.name}</span>
          <span className="shrink-0 text-slate-500 tabular-nums">{Math.ceil(file.sizeBytes / 1024)} KB</span>
        </button>
      ))}
    </div>
  );
};
