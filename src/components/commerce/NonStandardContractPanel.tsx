import { API_MODE } from '@/services/http';
import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  CheckSquare,
  Download,
  Eye,
  FileCheck2,
  FileSearch2,
  FileSignature,
  FileText,
  Loader2,
  Lock,
  ShieldCheck,
  Square,
  Upload,
} from 'lucide-react';
import {
  downloadCountersignedPdf,
  getLatestContractRedline,
  openCountersignedPdfPreview,
  saveContractProfile,
  uploadCountersignedPdf,
  type ClausePreset,
  type ContractRedlineReview,
  type ContractTemplateMode,
  type ContractUpgradeProfile,
  type LegalChecklistState,
} from '@/services/api/commerceUpgrade.api';
import { ContractAiRedlineDrawer } from '@/components/commerce/ContractAiRedlineDrawer';
import type { ContractSealSnapshot } from '@/services/api/commerce.api';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];

interface NonStandardContractPanelProps {
  contractId: string;
  contractCode: string;
  profile: ContractUpgradeProfile;
  sealSnapshot: ContractSealSnapshot | null;
  canDownload: boolean;
  onProfileUpdated: (next: ContractUpgradeProfile) => void;
  onOpenStandardPreview: () => void;
  onToast: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

const CLAUSE_PRESETS: Array<{ key: ClausePreset; label: string; highlights: string[] }> = [
  {
    key: 'hardware',
    label: '硬件购销条款',
    highlights: ['原厂序列号验货签收', 'DOA 换货与维保衔接', '到货节点结算与所有权保留'],
  },
  {
    key: 'software',
    label: '软件授权条款',
    highlights: ['授权点数与激活期限', '电子交付即履行完毕', '版本升级与订阅续费'],
  },
  {
    key: 'service',
    label: '技术服务条款',
    highlights: ['SLA 响应时效与驻场范围', '实施里程碑与终验单', '数据保密与合规义务'],
  },
];

const LEGAL_CHECK_ITEMS: Array<{ key: keyof LegalChecklistState; label: string }> = [
  { key: 'liabilityCap', label: '违约金与赔偿上限符合约定比例' },
  { key: 'ipOwnership', label: '知识产权归属与保密义务无越界' },
  { key: 'paymentTerms', label: '付款节点、开票条件与验收期限清晰' },
  { key: 'disputeJurisdiction', label: '争议管辖法院与解除条款已复核' },
];

export const NonStandardContractPanel: React.FC<NonStandardContractPanelProps> = ({
  contractId,
  contractCode,
  profile,
  sealSnapshot,
  canDownload,
  onProfileUpdated,
  onOpenStandardPreview,
  onToast,
}) => {
  const modeLayoutId = `contract-tpl-mode-${useId()}`;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [redlineOpen, setRedlineOpen] = useState(false);
  const [latestRedline, setLatestRedline] = useState<ContractRedlineReview | null>(null);

  const { contractTemplateMode: templateMode, clausePreset, legalChecklist } = profile;

  useEffect(() => {
    if (templateMode !== 'party_a_custom' || !contractId) return;
    let cancelled = false;
    getLatestContractRedline(contractId)
      .then((res) => {
        if (!cancelled) setLatestRedline(res.data);
      })
      .catch(() => {
        if (!cancelled) setLatestRedline(null);
      });
    return () => {
      cancelled = true;
    };
  }, [contractId, templateMode]);
  const remote = API_MODE === 'remote';
  const [draft, setDraft] = useState(legalChecklist);
  const archived = remote && Boolean(profile.countersignedPdfKey);
  const checklist = remote ? draft : legalChecklist;
  const checkedCount = archived
    ? LEGAL_CHECK_ITEMS.length
    : LEGAL_CHECK_ITEMS.filter((it) => checklist[it.key]).length;
  const allLegalChecked = checkedCount === LEGAL_CHECK_ITEMS.length;
  const checkPct = Math.round((checkedCount / LEGAL_CHECK_ITEMS.length) * 100);
  const currentClause = CLAUSE_PRESETS.find((c) => c.key === clausePreset) || CLAUSE_PRESETS[0];

  const setMode = (nextMode: ContractTemplateMode) => {
    if (remote || nextMode === templateMode) return;
    onProfileUpdated(saveContractProfile(contractId, { contractTemplateMode: nextMode }));
  };

  const setPreset = (nextPreset: ClausePreset) => {
    if (remote || nextPreset === clausePreset) return;
    onProfileUpdated(
      saveContractProfile(contractId, { contractTemplateMode: 'standard', clausePreset: nextPreset })
    );
  };

  const toggleLegalItem = (key: keyof LegalChecklistState) => {
    if (archived) return;
    if (remote) {
      setDraft({ ...checklist, [key]: !checklist[key] });
    } else {
      onProfileUpdated(
        saveContractProfile(contractId, {
          legalChecklist: { ...checklist, [key]: !checklist[key] },
        })
      );
    }
  };

  const processUploadFile = async (file: File) => {
    if (!allLegalChecked) {
      onToast('请先完成全部 4 项法务核对后再上传双章定稿 PDF', 'warning');
      return;
    }
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      onToast('仅支持上传 PDF 格式合同定稿', 'warning');
      return;
    }
    setUploading(true);
    try {
      const res = await uploadCountersignedPdf(contractId, file, checklist);
      if (remote) {
        onProfileUpdated({ ...profile, countersignedPdfKey: res.data.fileKey });
      } else {
        onProfileUpdated(
          saveContractProfile(contractId, {
            contractTemplateMode: 'party_a_custom',
            legalChecklist: checklist,
            countersignedPdfKey: res.data.fileKey,
            countersignedFileName: res.data.fileName,
            countersignedUploadedAt: res.data.uploadedAt,
          })
        );
      }
      onToast('双章定稿 PDF 已归档', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF 归档上传失败', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleFileChange: React.ChangeEventHandler<HTMLInputElement> = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processUploadFile(file);
  };

  const handleDrop: React.DragEventHandler<HTMLDivElement> = async (e) => {
    e.preventDefault();
    setDragging(false);
    if (archived || uploading) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processUploadFile(file);
  };

  const handlePreviewPdf = async () => {
    setPreviewing(true);
    try {
      const url = await openCountersignedPdfPreview(contractId);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF 预览失败', 'error');
    } finally {
      setPreviewing(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!canDownload) return onToast('当前账号暂不支持下载，可在线预览', 'warning');
    try {
      await downloadCountersignedPdf(
        contractId,
        profile.countersignedFileName || `${contractCode}_甲方非标双章定稿.pdf`
      );
      onToast('已开始下载双章定稿 PDF', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '下载失败', 'error');
    }
  };

  const modeChoices = (
    [
      ['standard', '我司标准制式', FileSignature],
      ['party_a_custom', '甲方非标合同', ShieldCheck],
    ] as const
  ).filter(([v]) => !remote || v === templateMode);

  return (
    <div className="space-y-4">
      {/* 顶部模式切换与归档状态胶囊 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
        {remote ? (
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]">
            {templateMode === 'standard' ? (
              <FileSignature className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            <span>{templateMode === 'standard' ? '我司标准制式' : '甲方非标合同'}</span>
          </span>
        ) : (
          <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-[9px] bg-[#F3F6FA] p-1">
            {modeChoices.map(([val, label, Icon]) => {
              const active = templateMode === val;
              return (
                <button
                  key={val}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(val)}
                  className={`relative inline-flex min-h-8 items-center gap-1.5 rounded-[7px] px-3 py-1 text-xs transition-colors active:scale-[0.98] ${
                    active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId={modeLayoutId}
                      transition={{ duration: 0.22, ease: EASE_OUT }}
                      className="absolute inset-0 rounded-[7px] bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                    />
                  )}
                  <Icon className={`relative z-10 h-3.5 w-3.5 ${active ? 'text-[#2356D8]' : 'text-slate-400'}`} />
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>
        )}

        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ${
            templateMode === 'party_a_custom'
              ? profile.countersignedPdfKey
                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                : 'bg-amber-50 text-[#B45309] ring-amber-200'
              : sealSnapshot
              ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
              : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
          }`}
        >
          {(templateMode === 'party_a_custom' ? Boolean(profile.countersignedPdfKey) : Boolean(sealSnapshot)) && (
            <CheckCircle2 className="h-3 w-3" />
          )}
          <span>
            {templateMode === 'party_a_custom'
              ? profile.countersignedPdfKey
                ? '双章定稿已归档'
                : `法务核对 ${checkedCount}/4`
              : sealSnapshot
              ? `已用印 · ${sealSnapshot.verifyCode}`
              : '待电子用印'}
          </span>
        </span>
      </div>

      <AnimatePresence mode="wait">
        {templateMode === 'standard' ? (
          <motion.div
            key="standard"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11.5px] font-medium text-slate-500">条款预设</span>
              {CLAUSE_PRESETS.filter((p) => !remote || p.key === clausePreset).map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={remote}
                  aria-pressed={clausePreset === preset.key}
                  onClick={() => setPreset(preset.key)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition active:scale-[0.98] ${
                    clausePreset === preset.key
                      ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                      : 'bg-[#F8FAFC] text-slate-600 ring-1 ring-[#E2E8F0] hover:bg-white hover:text-slate-900'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3 rounded-xl bg-[#F8FAFD] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1.5">
                <div className="text-xs font-semibold text-slate-900">
                  {currentClause.label}核心要点
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-slate-600">
                  {currentClause.highlights.map((h) => (
                    <span key={h} className="inline-flex items-center gap-1.5">
                      <FileCheck2 className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                      <span>{h}</span>
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenStandardPreview}
                className="oa-btn-brand h-9 shrink-0 justify-center px-3.5 text-xs active:scale-[0.98]"
              >
                <FileSignature className="h-3.5 w-3.5" />
                <span>{sealSnapshot ? '查看签章定稿' : '预览制式合同并盖章'}</span>
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="party_a_custom"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="space-y-4"
          >
            {/* 4 项法务核对清单 + 信任进度条 */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-800">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>法务核对清单</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => setRedlineOpen(true)}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FE] active:scale-[0.98]"
                  >
                    <FileSearch2 className="h-3.5 w-3.5" />
                    <span>合同风险审阅</span>
                    {latestRedline && (
                      <span
                        className={`rounded-full px-1.5 py-px text-[10px] tabular-nums ${
                          latestRedline.acknowledgedAt
                            ? 'bg-emerald-100 text-[#0F8A5F]'
                            : latestRedline.highRiskCount > 0
                            ? 'bg-rose-100 text-[#DC2626]'
                            : 'bg-white text-[#1D46B8]'
                        }`}
                      >
                        {latestRedline.acknowledgedAt
                          ? '已复核'
                          : latestRedline.highRiskCount > 0
                          ? `高危 ${latestRedline.highRiskCount}`
                          : '已审'}
                      </span>
                    )}
                  </button>
                  <span
                    className={`text-[11px] font-semibold tabular-nums ${
                      allLegalChecked ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                    }`}
                  >
                    已完成 {checkedCount} / {LEGAL_CHECK_ITEMS.length}
                  </span>
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                <motion.div
                  initial={false}
                  animate={{ width: `${checkPct}%` }}
                  transition={{ duration: 0.25, ease: EASE_OUT }}
                  className={`h-full rounded-full ${
                    allLegalChecked ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                  }`}
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {LEGAL_CHECK_ITEMS.map((item) => {
                  const checked = archived || checklist[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={archived}
                      aria-pressed={checked}
                      onClick={() => toggleLegalItem(item.key)}
                      className={`flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-left text-[11.5px] leading-snug transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
                        checked
                          ? 'bg-emerald-50/75 font-medium text-[#0F8A5F] ring-1 ring-emerald-200/90'
                          : 'bg-[#F8FAFC] text-slate-600 ring-1 ring-[#E2E8F0] hover:bg-white hover:text-slate-900 hover:ring-[#CBD5E1]'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#0F8A5F]" />
                      ) : (
                        <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      )}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 双章 PDF 归档文件卡 / 拖拽上传区 */}
            <input
              aria-label="选择双方盖章定稿 PDF"
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={handleFileChange}
            />

            {profile.countersignedPdfKey ? (
              <div className="flex flex-col gap-3 rounded-xl border border-emerald-200/90 bg-emerald-50/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-[#0F8A5F] shadow-sm ring-1 ring-emerald-200/80">
                    <FileText className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0">
                    <div
                      className="truncate text-xs font-semibold text-slate-900"
                      title={profile.countersignedFileName || `${contractCode}_甲方非标双章定稿.pdf`}
                    >
                      {profile.countersignedFileName || `${contractCode}_甲方非标双章定稿.pdf`}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-slate-500">
                      <span className="font-medium text-[#0F8A5F]">双章已归档</span>
                      {profile.countersignedUploadedAt && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span>{profile.countersignedUploadedAt}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={previewing}
                    onClick={handlePreviewPdf}
                    className="oa-btn-subtle h-8 px-3 text-xs active:scale-[0.98]"
                  >
                    {previewing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    <span>{previewing ? '打开中' : '预览'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canDownload}
                    title={canDownload ? '下载已归档合同' : '仅支持在线预览'}
                    onClick={handleDownloadPdf}
                    className={`oa-btn-ghost h-8 px-3 text-xs active:scale-[0.98] ${
                      !canDownload ? 'cursor-not-allowed opacity-60' : ''
                    }`}
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{canDownload ? '下载' : '仅预览'}</span>
                  </button>
                  {!archived && (
                    <button
                      type="button"
                      disabled={!allLegalChecked || uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="oa-btn-ghost h-8 px-3 text-xs active:scale-[0.98]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploading ? '上传中' : '替换 PDF'}</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!archived && allLegalChecked && !uploading) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex flex-col items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-4 transition-colors sm:flex-row ${
                  dragging
                    ? 'border-[#2356D8] bg-[#EEF3FF]/70'
                    : allLegalChecked
                    ? 'border-[#93B4FD] bg-[#F8FAFD] hover:border-[#2356D8]'
                    : 'border-[#DCE4F0] bg-[#FAFBFD]'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ${
                      allLegalChecked
                        ? 'bg-[#EEF3FF] text-[#2356D8] ring-[#C7D8FE]'
                        : 'bg-slate-100 text-slate-400 ring-slate-200'
                    }`}
                  >
                    {allLegalChecked ? (
                      <Upload className="h-4 w-4" />
                    ) : (
                      <Lock className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900">
                      {allLegalChecked ? '上传双方盖章定稿 PDF' : '待完成法务核对'}
                    </div>
                    <div role="status" className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                      {allLegalChecked
                        ? '选择 PDF 或拖到这里'
                        : `还需勾选 ${LEGAL_CHECK_ITEMS.length - checkedCount} 项才能上传`}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  hidden={archived}
                  disabled={archived || !allLegalChecked || uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className={
                    archived
                      ? 'hidden'
                      : 'oa-btn-brand h-8 w-full shrink-0 justify-center px-3.5 text-xs active:scale-[0.98] sm:w-auto'
                  }
                >
                  {uploading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>{uploading ? '上传中' : '上传双章 PDF'}</span>
                </button>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <ContractAiRedlineDrawer
        open={redlineOpen}
        onClose={() => setRedlineOpen(false)}
        contractId={contractId}
        contractCode={contractCode}
        readOnly={archived}
        onAcknowledged={(rev, syncedChecklist) => {
          setLatestRedline(rev);
          if (!syncedChecklist) return;
          if (remote) {
            setDraft(syncedChecklist);
          } else {
            onProfileUpdated(
              saveContractProfile(contractId, {
                contractTemplateMode: 'party_a_custom',
                legalChecklist: syncedChecklist,
              })
            );
          }
        }}
        onToast={onToast}
      />
    </div>
  );
};
