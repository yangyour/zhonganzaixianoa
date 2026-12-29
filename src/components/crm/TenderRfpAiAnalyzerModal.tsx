import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, Award, CheckCircle2, Download, FileSpreadsheet, FileText,
  Loader2, RefreshCw, Save, ShieldAlert, ShieldCheck, Upload, X,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { VendorLogo } from '@/components/common/VendorLogo';
import { StatusBadge } from '@/components/common/StatusBadge';
import { ProgressBar, SegmentedTabs } from '@/components/ui/StripeKit';
import { useOAStore } from '@/store/OAStoreContext';
import {
  analyzeProjectRfp, exportRfpDeviationTable, getLatestRfpReview, saveRfpReview,
  type RfpDeviationRow, type RfpDeviationType, type RfpReviewRecord, type RfpRiskStatus,
} from '@/services/api/salesUpgrade.api';
import { API_MODE } from '@/services/http';

export interface TenderRfpAiAnalyzerModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  projectName: string;
  brand: string;
  onBiddingSynced?: () => void;
  onNotify?: (message: string, tone?: 'success' | 'warning' | 'info') => void;
}

type RfpTabKey = 'risks' | 'certs' | 'deviations';
const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

const RISK_STATUS_BADGE: Record<RfpRiskStatus, { label: string; cls: string }> = {
  matched: { label: '已满足', cls: '!border-[#96E0C3] !bg-gradient-to-br !from-[#F0FDF9] !to-[#D1FAE5] !text-[#065F46] [&>span:first-child]:!bg-[#0F8A5F]' },
  pending: { label: '待补齐', cls: '!border-[#FBC882] !bg-gradient-to-br !from-[#FFFDF5] !to-[#FEF3C7] !text-[#9A3412] [&>span:first-child]:!bg-[#D97706]' },
  gap: { label: '缺口高危', cls: '!border-[#F9B5C4] !bg-gradient-to-br !from-[#FFF5F7] !to-[#FFE4E6] !text-[#BE123C] [&>span:first-child]:!bg-[#DC2626]' },
};

const DEV_SELECT_CLS: Record<RfpDeviationType, string> = {
  无偏离: 'border-[#DCE3EE] bg-white text-slate-700',
  正偏离: 'border-emerald-200 bg-emerald-50/70 text-[#0F8A5F]',
  负偏离: 'border-rose-200 bg-rose-50/70 text-[#DC2626]',
};

const cleanClauseNo = (raw: string) => (raw || '').replace(/[\u2605\u2606\u2713\u2714\u25cb\u25cf\u25b2]/g, '').trim();

export const TenderRfpAiAnalyzerModal: React.FC<TenderRfpAiAnalyzerModalProps> = ({
  open, onClose, projectId, projectName, brand, onBiddingSynced, onNotify,
}) => {
  const hrCoreEnabled = useOAStore().isFeatureEnabled('hr.core');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [busy, setBusy] = useState<'idle' | 'loading' | 'analyzing' | 'saving' | 'syncing' | 'exporting'>('idle');
  const [dragging, setDragging] = useState(false);
  const [review, setReview] = useState<RfpReviewRecord | null>(null);
  const [deviationRows, setDeviationRows] = useState<RfpDeviationRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [activeTab, setActiveTab] = useState<RfpTabKey>('risks');
  const [showInputBox, setShowInputBox] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState('');
  const [inputError, setInputError] = useState('');
  const [devFilter, setDevFilter] = useState<'all' | RfpDeviationType>('all');

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setBusy('loading');
    setReview(null);
    setDeviationRows([]);
    setRawText('');
    setSelectedFile(null);
    setDevFilter('all');
    setActiveTab('risks');
    setShowInputBox(false);
    setInputError('');
    void getLatestRfpReview(projectId, ctrl.signal)
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setReview(res);
        setDeviationRows(res ? res.deviationRows.map((r) => ({ ...r })) : []);
        setDirty(false);
        setShowInputBox(!res);
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        setShowInputBox(true);
        setInputError('无法读取上次应标记录，请重新打开或选择标书');
      })
      .finally(() => { if (!ctrl.signal.aborted) setBusy('idle'); });
    return () => ctrl.abort();
  }, [open, projectId]);

  const metrics = useMemo(() => {
    const risks = review?.disqualifyRisks || [];
    const certs = review?.certMatches || [];
    const certMatched = certs.filter((c) => c.inStockCount > 0).length;
    return {
      totalRisks: risks.length,
      gapCount: risks.filter((r) => r.status === 'gap').length,
      pendingCount: risks.filter((r) => r.status === 'pending').length,
      certMatched,
      certTotal: certs.length,
      certPct: certs.length > 0 ? Math.round((certMatched / certs.length) * 100) : 100,
    };
  }, [review]);

  const pickFile = (file?: File | null) => {
    if (!file) return;
    if (!/\.(docx|pdf|txt|md)$/i.test(file.name)) return setInputError('仅支持 DOCX、PDF、TXT 和 Markdown 文件');
    if (file.size > 25 * 1024 * 1024) return setInputError('单个文件不能超过 25 MB');
    setInputError('');
    setSelectedFile(file);
  };

  const handleAnalyze = async () => {
    if (busy !== 'idle') return;
    if (!selectedFile && !rawText.trim()) return setInputError('请上传招标文件或粘贴技术要求正文');
    setInputError('');
    setBusy('analyzing');
    try {
      const res = await analyzeProjectRfp(projectId, {
        file: selectedFile || undefined,
        rawText: rawText.trim() || undefined,
        fileName: selectedFile?.name || `${projectName}_技术规范节选.txt`,
        fallbackBrand: brand,
      });
      setReview(res);
      setDeviationRows(res.deviationRows.map((r) => ({ ...r })));
      setDirty(false);
      setShowInputBox(false);
      setActiveTab('risks');
      setDevFilter('all');
      onNotify?.('标书排雷与偏离表初稿已生成', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '标书解析失败';
      setInputError(msg);
      onNotify?.(msg, 'warning');
    } finally {
      setBusy('idle');
    }
  };

  const handlePersist = async (mode: 'sync' | 'save') => {
    if (!review || busy !== 'idle') return;
    setBusy(mode === 'sync' ? 'syncing' : 'saving');
    try {
      const updated = await saveRfpReview(projectId, review.id, {
        deviationRows, disqualifyRisks: review.disqualifyRisks,
        ...(mode === 'sync' ? { syncToAuthLetters: true } : { confirm: true }),
      });
      setReview(updated);
      if (mode === 'sync') { onBiddingSynced?.(); onNotify?.('已同步补齐缺失的原厂授权函跟踪项', 'success'); }
      else { setDeviationRows(updated.deviationRows.map((r) => ({ ...r }))); setDirty(false); onNotify?.('点对点技术偏离表已确认保存', 'success'); }
    } catch (err) { onNotify?.(err instanceof Error ? err.message : mode === 'sync' ? '同步授权函失败' : '保存失败', 'warning'); }
    finally { setBusy('idle'); }
  };

  const handleExport = async () => {
    if (!review || busy !== 'idle') return;
    setBusy('exporting');
    try {
      await exportRfpDeviationTable(projectId, review.id, { projectName, record: { ...review, deviationRows } });
      onNotify?.('点对点技术偏离表已导出', 'success');
    } catch (err) { onNotify?.(err instanceof Error ? err.message : '导出失败', 'warning'); }
    finally { setBusy('idle'); }
  };

  const updateRow = (idx: number, patch: Partial<RfpDeviationRow>) => {
    setDeviationRows((prev) => prev.map((r, i) => (i === idx ? { ...r, ...patch } : r)));
    setDirty(true);
  };

  const writing = busy === 'saving' || busy === 'syncing' || busy === 'analyzing';
  return (
    <Modal
      open={open} onClose={() => { if (!writing) onClose(); }} title="标书排雷与应标偏离表" subtitle={projectName}
      icon={<FileSpreadsheet className="h-4 w-4" />} tone="brand" canvas maxWidthClass="max-w-5xl"
      footerLeft={review ? (
        <span className="inline-flex items-center gap-1.5 text-[11.5px] tabular-nums text-slate-500">
          {review.confirmedAt && !dirty ? (
            <><CheckCircle2 className="h-3.5 w-3.5 text-[#0F8A5F]" />已确认 · {review.confirmedAt.slice(0, 16).replace("T", " ")}</>
          ) : (
            <><AlertTriangle className="h-3.5 w-3.5 text-[#D97706]" />{dirty ? '偏离表有未保存改动' : '请人工复核后确认保存'}</>
          )}
        </span>
      ) : undefined}
      footer={
        <>
          <button type="button" disabled={writing} onClick={onClose} className="oa-btn-ghost h-8 px-3 text-xs">关闭</button>
          {review && (
            <>
              <button type="button" disabled={busy !== 'idle'} onClick={() => void handleExport()} className="oa-btn-ghost h-8 px-3 text-xs active:scale-[0.98]">
                {busy === 'exporting' ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" /> : <Download className="h-3.5 w-3.5 text-[#2356D8]" />}
                导出偏离表
              </button>
              <button type="button" disabled={busy !== 'idle'} onClick={() => void handlePersist('save')} className="oa-btn-brand h-8 px-3.5 text-xs active:scale-[0.98]">
                {busy === 'saving' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                {busy === 'saving' ? '保存中...' : '确认保存'}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="space-y-3.5 text-xs tabular-nums">
        {review && !showInputBox && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE4F0] bg-white px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-[#2356D8]" />
              <span className="truncate font-semibold text-slate-900">{review.fileName}</span>
              <span className="shrink-0 text-[11px] text-slate-400">拆标时间 {review.createdAt.slice(0, 16).replace("T", " ")}</span>
            </div>
            <button type="button" onClick={() => setShowInputBox(true)} className="oa-btn-ghost h-7 shrink-0 px-2.5 text-[11px] active:scale-[0.98]">
              <RefreshCw className="h-3 w-3 text-[#2356D8]" />重新上传 / 粘贴标书
            </button>
          </div>
        )}

        <AnimatePresence initial={false}>
          {showInputBox && (
            <motion.div
              initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
              className="rounded-xl border border-[#DCE4F0] bg-white p-4"
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                <div
                  role="button" aria-label="选择招标文件" aria-disabled={writing} tabIndex={writing ? -1 : 0}
                  onClick={() => { if (!writing) fileInputRef.current?.click(); }}
                  onKeyDown={(e) => {
                    if (writing || e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }}
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); if (!writing) pickFile(e.dataTransfer.files?.[0]); }}
                  className={`relative flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed px-4 py-5 text-center transition md:col-span-5 ${
                    dragging ? 'border-[#2356D8] bg-[#EEF3FF]/70' : selectedFile ? 'border-[#93B4FD] bg-[#F5F8FF]' : 'border-[#CBD5E1] bg-[#F7F9FC] hover:border-[#2356D8] hover:bg-[#F3F7FF]'
                  }`}
                >
                  <input disabled={writing} onClick={(e) => e.stopPropagation()} ref={fileInputRef} type="file" accept=".docx,.pdf,.txt,.md" className="hidden"
                    onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
                  {selectedFile && (
                    <button
                      type="button"
                      disabled={writing}
                      aria-label="清除已选文件"
                      onClick={(e) => { e.stopPropagation(); setSelectedFile(null); }}
                      className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition hover:bg-white hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <Upload className="h-5 w-5 text-[#2356D8]" />
                  <div className="mt-2 max-w-full truncate px-2 font-semibold text-slate-800">{selectedFile ? selectedFile.name : '拖拽或选择招标文件'}</div>
                  <div className="mt-1 text-[11px] text-slate-400">
                    {selectedFile ? `${(selectedFile.size / 1024).toFixed(1)} KB · 点击更换` : 'DOCX / PDF / TXT / MD，限 25 MB'}
                  </div>
                </div>
                <div className="flex flex-col md:col-span-7">
                  <textarea aria-label="招标要求正文" disabled={writing} rows={4} value={rawText} onChange={(e) => { setRawText(e.target.value); if (inputError) setInputError(''); }}
                    placeholder="也可直接粘贴招标文件中的资格要求、实质性条款或技术规格正文..." className="oa-input min-h-[100px] flex-1 resize-none py-2 text-xs leading-relaxed" />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {API_MODE !== 'remote' && (
                        <button
                          type="button"
                          disabled={writing}
                          onClick={() => {
                            setInputError('');
                            setRawText(
                              `第一章 资格审查：须提供所投 ${brand || '深信服'} 核心设备针对本项目的原厂唯一授权函及 3 年原厂售后服务承诺函。\n` +
                              '第三章 团队资质：拟派项目经理须持有有效 PMP 与 CISP 认证，核心实施专家须具备 CCIE 或同等级厂商高级认证。\n' +
                              '第四章 技术规格：核心边界防火墙吞吐量 >= 20Gbps，支持双机热备及与终端安全联动一键隔离失陷主机。'
                            );
                          }}
                          className="oa-btn-ghost h-7 px-2 text-[11px] text-[#2356D8]"
                        >
                          填入示例标书条款
                        </button>
                      )}
                      {inputError && <span className="text-[11px] text-[#DC2626]" role="alert">{inputError}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      {review && <button type="button" onClick={() => setShowInputBox(false)} className="oa-btn-ghost h-8 px-2.5 text-xs">收起</button>}
                      <button type="button" disabled={busy !== 'idle'} onClick={() => void handleAnalyze()} className="oa-btn-brand h-8 px-3.5 text-xs active:scale-[0.98]">
                        {busy === 'analyzing' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                        {busy === 'analyzing' ? '拆标排雷中...' : '开始拆标排雷'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {busy === 'loading' && !review && (
          <div className="space-y-3 rounded-xl border border-[#DCE4F0] bg-white p-4" aria-busy="true">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[0, 1, 2].map((i) => <span key={i} className="oa-skeleton h-14 rounded-lg" />)}
            </div>
            <span className="oa-skeleton block h-28 w-full rounded-lg" />
          </div>
        )}

        {review && (
          <>
            <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#DCE4F0] bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-slate-500">关键废标项</div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="text-xl font-bold text-slate-900">{metrics.totalRisks}<span className="ml-1 text-xs font-medium text-slate-400">条</span></span>
                  <span className="text-[11px] font-semibold">
                    {metrics.gapCount > 0 ? <span className="text-[#DC2626]">高危缺口 {metrics.gapCount}</span> : <span className="text-[#0F8A5F]">无高危缺口</span>}
                    {metrics.pendingCount > 0 && <span className="ml-2 text-[#D97706]">待补齐 {metrics.pendingCount}</span>}
                  </span>
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-slate-500">参标资质满足度</div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  {hrCoreEnabled ? (
                    <>
                      <span className={`text-xl font-bold ${metrics.certPct >= 80 ? 'text-[#0F8A5F]' : metrics.certPct >= 50 ? 'text-[#D97706]' : 'text-[#DC2626]'}`}>
                        {metrics.certPct}%
                      </span>
                      <span className="text-[11px] text-slate-500">在职匹配 {metrics.certMatched} / {metrics.certTotal} 项</span>
                    </>
                  ) : (
                    <>
                      <span className="text-xl font-bold text-slate-900">{metrics.certTotal}<span className="ml-1 text-xs font-medium text-slate-400">项资质</span></span>
                      <span className="text-[11px] text-slate-400">按标书要求核对</span>
                    </>
                  )}
                </div>
                {hrCoreEnabled && (
                  <div className="mt-1.5">
                    <ProgressBar
                      value={metrics.certPct}
                      showLabel={false}
                      widthClass="w-full"
                      tone={metrics.certPct >= 80 ? 'emerald' : metrics.certPct >= 50 ? 'amber' : 'rose'}
                    />
                  </div>
                )}
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] font-medium text-slate-500">参数倾向品牌</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <div className="min-w-0">{review.tendencyBrand ? <VendorLogo brand={review.tendencyBrand} size="sm" showName /> : <span className="font-semibold text-slate-700">无明显倾向</span>}</div>
                  {review.tendencyBrand && <span className="shrink-0 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-bold text-[#1D46B8]">置信度 {review.tendencyConfidence}%</span>}
                </div>
                {review.tendencyReason && <p className="mt-1 truncate text-[11px] text-slate-400" title={review.tendencyReason}>{review.tendencyReason}</p>}
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5">
                <SegmentedTabs
                  layoutId="rfp-analyzer-tabs"
                  value={activeTab}
                  onChange={(v) => setActiveTab(v as RfpTabKey)}
                  options={[
                    { value: 'risks', label: '废标红线排雷', count: review.disqualifyRisks.length },
                    { value: 'certs', label: '参标资质匹配', count: review.certMatches.length },
                    { value: 'deviations', label: '点对点偏离表', count: deviationRows.length },
                  ]}
                />
                {activeTab === 'risks' && (
                  <button type="button" disabled={busy !== 'idle'} onClick={() => void handlePersist('sync')} className="oa-btn-ghost h-7 shrink-0 px-2.5 text-[11px] active:scale-[0.98]">
                    {busy === 'syncing' ? <Loader2 className="h-3 w-3 animate-spin text-[#2356D8]" /> : <ShieldCheck className="h-3 w-3 text-[#2356D8]" />}
                    一键补齐原厂授权函
                  </button>
                )}
                {activeTab === 'deviations' && deviationRows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {(['all', '负偏离', '正偏离', '无偏离'] as const).map((k) => {
                      const cnt = k === 'all' ? deviationRows.length : deviationRows.filter((r) => r.deviation === k).length;
                      const active = devFilter === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setDevFilter(k)}
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums transition ${
                            active
                              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                              : 'bg-white text-slate-500 ring-1 ring-inset ring-[#E2E8F0] hover:text-slate-800'
                          }`}
                        >
                          {k === 'all' ? '全部' : k} {cnt}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <AnimatePresence mode="wait" initial={false}>
                {activeTab === 'risks' && (
                  <motion.div key="risks" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease: EASE_OUT }} className="divide-y divide-[#EDF2F7]">
                    {review.disqualifyRisks.length === 0 ? (
                      <div className="px-4 py-8 text-center text-slate-400">未检出实质性废标条款</div>
                    ) : review.disqualifyRisks.map((risk, idx) => {
                      const badge = RISK_STATUS_BADGE[risk.status] || RISK_STATUS_BADGE.pending;
                      return (
                        <div key={`${risk.clauseNo}-${idx}`} className="space-y-1.5 px-4 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                              <ShieldAlert className={`h-3.5 w-3.5 shrink-0 ${risk.status === 'gap' ? 'text-[#DC2626]' : risk.status === 'pending' ? 'text-[#D97706]' : 'text-[#0F8A5F]'}`} />
                              <span>{cleanClauseNo(risk.clauseNo) || `实质性条款 ${idx + 1}`}</span>
                            </div>
                            <StatusBadge value={badge.label} className={badge.cls} />
                          </div>
                          <div className="leading-relaxed text-slate-700">{cleanClauseNo(risk.requirement)}</div>
                          <div className="text-[11px] leading-relaxed text-slate-500">应对建议：{risk.advice}</div>
                        </div>
                      );
                    })}
                  </motion.div>
                )}

                {activeTab === 'certs' && (
                  <motion.div key="certs" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease: EASE_OUT }} className="overflow-x-auto">
                    <table className="oa-table min-w-[500px] w-full text-xs">
                      <thead>
                        <tr>
                          <th className="px-4 py-2">标书要求资质</th>
                          <th className="px-3 py-2">核验状态</th>
                          {hrCoreEnabled && <th className="px-4 py-2">在职有效持证人</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {review.certMatches.length === 0 ? (
                          <tr><td colSpan={hrCoreEnabled ? 3 : 2} className="px-4 py-8 text-center text-slate-400">未识别到特定资质要求</td></tr>
                        ) : review.certMatches.map((cert) => {
                          const badge = hrCoreEnabled ? (cert.inStockCount > 0 ? RISK_STATUS_BADGE.matched : RISK_STATUS_BADGE.gap) : RISK_STATUS_BADGE.pending;
                          return (
                            <tr key={cert.certKeyword} className="oa-row">
                              <td className="whitespace-nowrap px-4 py-2.5 font-semibold text-slate-900">
                                <span className="inline-flex items-center gap-1.5"><Award className="h-3.5 w-3.5 text-[#2356D8]" />{cert.certKeyword}</span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2.5">
                                <StatusBadge value={hrCoreEnabled ? badge.label : '待核对'} className={badge.cls} />
                              </td>
                              {hrCoreEnabled && (
                                <td className="px-4 py-2.5">
                                  {cert.matchedStaff.length > 0 ? (
                                    <div className="flex flex-wrap gap-1.5">
                                      {cert.matchedStaff.map((s) => (
                                        <span key={s.id} className="inline-flex items-center gap-1 rounded-md bg-[#F3F6FA] px-2 py-0.5 text-[11px] text-slate-700">
                                          <span className="font-semibold text-slate-900">{s.name}</span>
                                          {s.expireDate && <span className="text-slate-400">至 {s.expireDate}</span>}
                                        </span>
                                      ))}
                                    </div>
                                  ) : <span className="text-[11px] font-medium text-[#DC2626]">在职人员暂无有效持证记录</span>}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </motion.div>
                )}

                {activeTab === 'deviations' && (
                  <motion.div key="deviations" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease: EASE_OUT }}>
                    {(() => {
                      const indexedRows = deviationRows
                        .map((row, idx) => ({ row, idx }))
                        .filter(({ row }) => devFilter === 'all' || row.deviation === devFilter);
                      if (indexedRows.length === 0) {
                        return <div className="px-4 py-8 text-center text-slate-400">暂无匹配的点对点偏离条目</div>;
                      }
                      return (
                        <>
                          <div className="divide-y divide-[#EDF2F7] md:hidden">
                            {indexedRows.map(({ row, idx }) => (
                              <div key={`m-${row.seq}-${idx}`} className="space-y-2 p-3.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="mr-1.5 font-mono text-[11px] text-slate-400">#{idx + 1}</span>
                                    <span className="font-semibold text-slate-900">{row.section}</span>
                                  </div>
                                  <select
                                    value={row.deviation}
                                    aria-label={`第 ${idx + 1} 项偏离类型`} disabled={writing}
                                    onChange={(e) => updateRow(idx, { deviation: e.target.value as RfpDeviationType })}
                                    className={`h-7 shrink-0 rounded-lg border px-2 text-[11px] font-semibold outline-none focus:border-[#2356D8] ${DEV_SELECT_CLS[row.deviation] || DEV_SELECT_CLS['无偏离']}`}
                                  >
                                    <option value="无偏离">无偏离</option>
                                    <option value="正偏离">正偏离</option>
                                    <option value="负偏离">负偏离</option>
                                  </select>
                                </div>
                                <div className="text-[11px] leading-relaxed text-slate-500">{cleanClauseNo(row.tenderSpec)}</div>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <input disabled={writing} aria-label={`第 ${idx + 1} 项应标型号`} value={row.ourModel} onChange={(e) => updateRow(idx, { ourModel: e.target.value })} placeholder="应标型号" className="oa-input h-8 text-xs font-medium" />
                                  <input disabled={writing} aria-label={`第 ${idx + 1} 项应答说明`} value={row.remark} onChange={(e) => updateRow(idx, { remark: e.target.value })} placeholder="填写应答说明" className="oa-input h-8 text-xs" />
                                </div>
                              </div>
                            ))}
                          </div>
                          <div className="hidden overflow-x-auto md:block">
                            <table className="oa-table min-w-[740px] w-full text-xs">
                              <thead>
                                <tr>
                                  <th className="w-10 px-3 py-2 text-center">#</th>
                                  <th className="w-[240px] px-3 py-2">招标章节与规格要求</th>
                                  <th className="w-[170px] px-2.5 py-2">我司应标型号</th>
                                  <th className="w-[104px] px-2.5 py-2">偏离类型</th>
                                  <th className="px-3 py-2">应答说明</th>
                                </tr>
                              </thead>
                              <tbody>
                                {indexedRows.map(({ row, idx }) => (
                                  <tr key={`${row.seq}-${idx}`} className="oa-row align-top">
                                    <td className="px-3 py-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                                    <td className="px-3 py-2.5">
                                      <div className="font-semibold text-slate-800">{row.section}</div>
                                      <div className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{cleanClauseNo(row.tenderSpec)}</div>
                                    </td>
                                    <td className="px-2.5 py-2">
                                      <input disabled={writing} aria-label={`第 ${idx + 1} 项应标型号`} value={row.ourModel} onChange={(e) => updateRow(idx, { ourModel: e.target.value })} placeholder="应标型号" className="oa-input h-8 text-xs font-medium" />
                                    </td>
                                    <td className="px-2.5 py-2">
                                      <select
                                        value={row.deviation}
                                        aria-label={`第 ${idx + 1} 项偏离类型`} disabled={writing}
                                        onChange={(e) => updateRow(idx, { deviation: e.target.value as RfpDeviationType })}
                                        className={`h-8 w-full rounded-lg border px-2 text-xs font-semibold outline-none focus:border-[#2356D8] ${DEV_SELECT_CLS[row.deviation] || DEV_SELECT_CLS['无偏离']}`}
                                      >
                                        <option value="无偏离">无偏离</option>
                                        <option value="正偏离">正偏离</option>
                                        <option value="负偏离">负偏离</option>
                                      </select>
                                    </td>
                                    <td className="px-3 py-2">
                                      <input disabled={writing} aria-label={`第 ${idx + 1} 项应答说明`} value={row.remark} onChange={(e) => updateRow(idx, { remark: e.target.value })} placeholder="填写应答说明" className="oa-input h-8 text-xs" />
                                      {row.ourSpec && <div className="mt-1 text-[10.5px] text-slate-400">{row.ourSpec}</div>}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </>
                      );
                    })()}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
