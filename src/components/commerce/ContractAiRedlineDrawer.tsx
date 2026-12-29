import { copyText } from '@/utils/copyText';
import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileSearch2,
  FileText,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SegmentedTabs } from '@/components/ui/StripeKit';
import {
  acknowledgeContractRedline,
  getLatestContractRedline,
  reviewContractRedlines,
  type ContractRedlineReview,
  type LegalChecklistState,
  type RedlineSeverity,
} from '@/services/api/commerceUpgrade.api';
import { useOAStore } from '@/store/OAStoreContext';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const SAMPLE_CLAUSES =
  '第四条 付款方式：甲方在收到业主最终付款后 30 日内向乙方支付合同尾款，乙方须先开具全额增值税专用发票。\n' +
  '第六条 验收条款：双方签署终验报告后办理结算，具体验收时间由甲方另行通知。\n' +
  '第九条 违约责任：如发生安全事件或工期延误，乙方应赔偿甲方全部损失并承担一切连带责任。\n' +
  '第十一条 知识产权：本项目实施涉及的全部知识产权归甲方所有。';

export interface ContractAiRedlineDrawerProps {
  open: boolean;
  onClose: () => void;
  contractId: string;
  contractCode: string;
  readOnly?: boolean;
  onAcknowledged?: (review: ContractRedlineReview, syncedChecklist?: LegalChecklistState) => void;
  onToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

const sevLabel = (s: RedlineSeverity) => (s === 'high' ? '高危' : s === 'medium' ? '中风险' : '低关注');
const overallLabel = (s: RedlineSeverity) => (s === 'high' ? '高风险' : s === 'medium' ? '中风险' : '无风险');

export const ContractAiRedlineDrawer: React.FC<ContractAiRedlineDrawerProps> = ({
  open,
  onClose,
  contractId,
  contractCode,
  readOnly = false,
  onAcknowledged,
  onToast,
}) => {
  const { user } = useOAStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<'file' | 'text'>('file');
  const [rawText, setRawText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [loadingLatest, setLoadingLatest] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [acking, setAcking] = useState(false);
  const [review, setReview] = useState<ContractRedlineReview | null>(null);
  const [ackNote, setAckNote] = useState('');
  const [syncChecklist, setSyncChecklist] = useState(true);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !contractId) return;
    let cancelled = false;
    setLoadingLatest(true);
    getLatestContractRedline(contractId)
      .then((res) => {
        if (!cancelled) {
          setReview(res.data);
          setAckNote(res.data?.humanAckNote || '');
        }
      })
      .catch(() => {
        if (!cancelled) setReview(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingLatest(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, contractId]);

  const runScan = async (payload: { file?: File; rawText?: string; fileName?: string }) => {
    setScanning(true);
    try {
      const res = await reviewContractRedlines(contractId, payload);
      setReview(res.data);
      setAckNote(res.data.humanAckNote || '');
      onToast(
        res.data.highRiskCount > 0 ? `审阅完成，发现 ${res.data.highRiskCount} 项高危条款` : '合同红线审阅已完成',
        res.data.highRiskCount > 0 ? 'warning' : 'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : '合同审阅失败，请重试', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleScanFile = (file: File) => {
    if (file.size > 25 * 1024 * 1024) return onToast('合同文件请控制在 25 MB 以内', 'warning');
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.pdf') && !lower.endsWith('.txt')) {
      return onToast('支持上传 .docx、.pdf 或 .txt 合同初稿', 'warning');
    }
    void runScan({ file, fileName: file.name });
  };

  const handleScanText = () => {
    const trimmed = rawText.trim();
    if (trimmed.length < 10) return onToast('请粘贴至少 10 个字的合同核心条款', 'warning');
    void runScan({ rawText: trimmed, fileName: `${contractCode}_粘贴条款初稿.txt` });
  };

  const handleCopySuggestion = async (ruleCode: string, text: string) => {
    try {
      await copyText(text);
      setCopiedCode(ruleCode);
      onToast('修改建议话术已复制', 'success');
      window.setTimeout(() => setCopiedCode((p) => (p === ruleCode ? null : p)), 1800);
    } catch {
      onToast('复制失败，请手动选中复制', 'warning');
    }
  };

  const handleConfirmAck = async () => {
    if (!review || acking) return;
    const trimmed = ackNote.trim();
    if (review.highRiskCount > 0 && !trimmed) {
      return onToast('存在高危条款，请先填写与甲方的协商修订或特批结论', 'warning');
    }
    setAcking(true);
    try {
      const finalNote = trimmed || '已逐条复核合同条款，确认无重大风险。';
      const res = await acknowledgeContractRedline(contractId, review.id, {
        ackNote: finalNote,
        syncChecklist,
        acknowledgedBy: user?.name || '商务经办人',
      });
      setReview(res.data);
      setAckNote(res.data.humanAckNote || finalNote);
      onAcknowledged?.(res.data, syncChecklist ? res.data.autoChecklist : undefined);
      onToast(syncChecklist ? '已确认并更新核对清单' : '法务复核意见已保存', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '提交复核确认失败', 'error');
    } finally {
      setAcking(false);
    }
  };

  const lowCount = review ? review.findings.filter((f) => f.severity === 'low').length : 0;
  const passedCount = review ? Math.max(0, 8 - review.findings.length) : 0;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="甲方非标合同风险审阅"
      subtitle={contractCode}
      badge={review ? <StatusBadge value={overallLabel(review.overallRiskLevel)} /> : undefined}
      tone={review?.overallRiskLevel === 'high' ? 'rose' : 'brand'}
      widthClass="max-w-3xl"
      zIndexClass="z-[60]"
      footer={
        review && !readOnly && !review.acknowledgedAt ? (
          <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 select-none">
              <input disabled={acking} type="checkbox" checked={syncChecklist} onChange={(e) => setSyncChecklist(e.target.checked)} className="h-3.5 w-3.5 rounded border-[#CBD5E1] text-[#2356D8] focus:ring-[#2356D8]" />
              <span>同步更新法务核对清单</span>
            </label>
            <div className="flex items-center justify-end gap-2">
              <button type="button" onClick={onClose} className="oa-btn-ghost h-8 px-3 text-xs">关闭</button>
              <button type="button" disabled={acking || scanning} aria-busy={acking} onClick={() => void handleConfirmAck()} className="oa-btn-brand h-8 px-3.5 text-xs active:scale-[0.98]">
                {acking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardCheck className="h-3.5 w-3.5" />}
                <span>{acking ? '提交中' : '确认复核'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex w-full justify-end">
            <button type="button" onClick={onClose} className="oa-btn-ghost h-8 px-3.5 text-xs">关闭</button>
          </div>
        )
      }
    >
      <div className="space-y-4">
        {!readOnly && (
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <SegmentedTabs
                layoutId="contract-redline-mode-tabs"
                value={inputMode}
                onChange={(v) => setInputMode(v as 'file' | 'text')}
                options={[
                  { value: 'file', label: '上传合同初稿' },
                  { value: 'text', label: '粘贴核心条款' },
                ]}
              />
              {inputMode === 'text' && (
                <button disabled={scanning} type="button" onClick={() => setRawText(SAMPLE_CLAUSES)} className="text-xs font-medium text-[#2356D8] hover:text-[#1B44B0] hover:underline">
                  填入典型条款试审
                </button>
              )}
            </div>

            <input aria-label="上传非标合同初稿" ref={fileInputRef} type="file" accept=".docx,.pdf,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) handleScanFile(f); }} />

            <AnimatePresence mode="wait" initial={false}>
              {inputMode === 'file' ? (
                <motion.div
                  key="file"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: EASE_OUT }}
                  onDragOver={(e) => { e.preventDefault(); if (!scanning) setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f && !scanning) handleScanFile(f); }}
                  className={`flex flex-col items-center justify-between gap-3 rounded-lg border border-dashed px-4 py-4 transition-colors sm:flex-row ${dragging ? 'border-[#2356D8] bg-[#EEF3FF]/60' : 'border-[#CBD5E1] bg-[#FAFBFD] hover:border-[#2356D8]'}`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8]">
                      {scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSearch2 className="h-4 w-4" />}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900">{scanning ? '正在审阅合同…' : '拖拽或上传甲方非标合同初稿'}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">支持 DOCX、PDF 和 TXT</div>
                    </div>
                  </div>
                  <button type="button" disabled={scanning} onClick={() => fileInputRef.current?.click()} className="oa-btn-brand h-8 w-full shrink-0 justify-center px-3.5 text-xs active:scale-[0.98] sm:w-auto">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{scanning ? '审阅中' : review ? '重新上传初稿' : '选择文件审阅'}</span>
                  </button>
                </motion.div>
              ) : (
                <motion.div key="text" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease: EASE_OUT }} className="space-y-2.5">
                  <textarea aria-label="合同核心条款" rows={4} value={rawText} onChange={(e) => setRawText(e.target.value)} placeholder="粘贴甲方合同中的付款条件、验收条款、违约赔偿、知识产权或争议管辖段落..." className="oa-input text-xs leading-relaxed" />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span role="status" className="text-[11px] text-slate-500">
                    {rawText.trim().length < 10 ? `还需 ${10 - rawText.trim().length} 个字` : `已输入 ${rawText.trim().length} 字`}
                  </span>
                    <button type="button" disabled={scanning || rawText.trim().length < 10} onClick={handleScanText} className="oa-btn-brand h-8 px-3.5 text-xs active:scale-[0.98]">
                      {scanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSearch2 className="h-3.5 w-3.5" />}
                      <span>{scanning ? '审阅中' : '开始红线审阅'}</span>
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {loadingLatest ? (
          <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-4" aria-busy="true">
            <span className="oa-skeleton block h-6 w-52 rounded-lg" />
            <span className="oa-skeleton block h-20 w-full rounded-lg" />
            <span className="oa-skeleton block h-20 w-full rounded-lg" />
          </div>
        ) : !review ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-10 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#EEF3FF] text-[#2356D8]">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div className="text-xs font-semibold text-slate-800">尚未进行合同红线审阅</div>
            <div className="text-[11.5px] text-slate-500">
              {readOnly ? '经办商务暂未提交该合同的风险审阅记录' : '上传甲方合同初稿或粘贴关键条款，即可排查付款、验收与赔偿风险'}
            </div>
          </div>
        ) : (
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: EASE_OUT }} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
              <div className="flex min-w-0 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-[#2356D8]" />
                <span className="truncate text-xs font-semibold text-slate-900">{review.draftFileName}</span>
                {review.createdAt && <span className="hidden text-[11px] tabular-nums text-slate-400 sm:inline">{review.createdAt.slice(0, 16).replace("T", " ")}</span>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#DC2626] ring-1 ring-rose-200/80">
                  <ShieldAlert className="h-3 w-3" />高危 {review.highRiskCount}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200/80">
                  <AlertTriangle className="h-3 w-3" />关注 {review.mediumRiskCount + lowCount}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                  <CheckCircle2 className="h-3 w-3" />合规 {passedCount}
                </span>
              </div>
            </div>

            {review.findings.length === 0 ? (
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3.5 text-xs text-[#0F8A5F]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="font-medium">已按 8 大法务红线完成排查，未发现明显高危或异常条款，可直接确认核验。</span>
              </div>
            ) : (
              <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                {review.findings.map((item, idx) => {
                  const copied = copiedCode === item.ruleCode;
                  return (
                    <div key={`${item.ruleCode}-${idx}`} className="space-y-2.5 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] font-semibold text-slate-900">{item.ruleName}</span>
                          <StatusBadge value={sevLabel(item.severity)} />
                        </div>
                        <span className="rounded-md bg-[#F3F6FA] px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                          {item.locator}
                        </span>
                      </div>
                      {item.matchedExcerpt && (
                        <div
                          className={`rounded-r-lg border-l-2 bg-[#F8FAFC] px-3 py-2 text-xs leading-relaxed text-slate-700 ${
                            item.severity === 'high'
                              ? 'border-rose-400'
                              : item.severity === 'medium'
                              ? 'border-amber-400'
                              : 'border-[#93B4FD]'
                          }`}
                        >
                          {item.matchedExcerpt}
                        </div>
                      )}
                      {item.riskExplain && <div className="text-[11.5px] leading-relaxed text-slate-600">{item.riskExplain}</div>}
                      {item.suggestedClause && (
                        <div className="flex flex-col gap-2 rounded-lg border border-[#C7D8FE]/90 bg-[#EEF3FF]/65 px-3 py-2.5 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-[11px] font-semibold text-[#1D46B8]">修改建议条款</div>
                            <div className="text-xs leading-relaxed text-slate-800">{item.suggestedClause}</div>
                          </div>
                          <button
                            type="button"
                            aria-label={`复制 ${item.ruleCode} 修改建议`}
                            onClick={() => void handleCopySuggestion(item.ruleCode, item.suggestedClause)}
                            className="inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-[#C7D8FE] bg-white px-2.5 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#EEF3FF] active:scale-[0.98]"
                          >
                            {copied ? (
                              <><Check className="h-3 w-3 text-[#0F8A5F]" /><span className="text-[#0F8A5F]">已复制</span></>
                            ) : (
                              <><Copy className="h-3 w-3" /><span>复制话术</span></>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-2.5 rounded-xl border border-[#E2E8F0] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800">人工核验备注</span>
                {review.acknowledgedAt && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[#0F8A5F] ring-1 ring-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />已确认 · {review.acknowledgedAt.slice(0, 16).replace("T", " ")}
                  </span>
                )}
              </div>
              {readOnly || review.acknowledgedAt ? (
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs text-slate-700">
                  {review.humanAckNote || '暂未填写人工核验结论'}
                </div>
              ) : (
                <textarea aria-label="复核结论"
                  disabled={acking}
                  aria-required={review.highRiskCount > 0}
                  rows={2}
                  value={ackNote}
                  onChange={(e) => setAckNote(e.target.value)}
                  placeholder="填写协商结果或特批说明"
                  className="oa-input text-xs leading-relaxed"
                />
              )}
            </div>
          </motion.div>
        )}
      </div>
    </Drawer>
  );
};
