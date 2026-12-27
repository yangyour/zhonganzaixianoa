import { API_MODE } from '@/services/http';
import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckSquare, Download, Eye, FileCheck2, FileSignature, ShieldCheck, Square, Upload,
} from 'lucide-react';
import {
  downloadCountersignedPdf, openCountersignedPdfPreview, saveContractProfile, uploadCountersignedPdf,
  type ClausePreset, type ContractTemplateMode, type ContractUpgradeProfile, type LegalChecklistState,
} from '@/services/api/commerceUpgrade.api';
import type { ContractSealSnapshot } from '@/services/api/commerce.api';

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
  { key: 'hardware', label: '硬件购销条款', highlights: ['原厂序列号验货签收', 'DOA 换货与维保衔接', '到货节点结算与所有权保留'] },
  { key: 'software', label: '软件授权条款', highlights: ['授权点数与激活期限', '电子交付即履行完毕', '软件版本升级与订阅续费'] },
  { key: 'service', label: '技术服务条款', highlights: ['SLA 响应时效与驻场范围', '实施里程碑与终验单', '数据保密与安全合规义务'] },
];

const LEGAL_CHECK_ITEMS: Array<{ key: keyof LegalChecklistState; label: string }> = [
  { key: 'liabilityCap', label: '违约金与赔偿上限不超过合同总额约定比例' },
  { key: 'ipOwnership', label: '知识产权归属与保密义务边界无越界' },
  { key: 'paymentTerms', label: '付款节点、开票条件与验收期限清晰无歧义' },
  { key: 'disputeJurisdiction', label: '争议管辖法院与合同解除条款已法务复核' },
];

export const NonStandardContractPanel: React.FC<NonStandardContractPanelProps> = ({
  contractId, contractCode, profile, sealSnapshot, canDownload,
  onProfileUpdated, onOpenStandardPreview, onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [previewing, setPreviewing] = useState(false);

  const { contractTemplateMode: templateMode, clausePreset, legalChecklist } = profile;
  const remote = API_MODE === 'remote';
  const [draft, setDraft] = useState(legalChecklist);
  const archived = remote && Boolean(profile.countersignedPdfKey);
  const checklist = remote ? draft : legalChecklist;
  const checkedCount = archived ? LEGAL_CHECK_ITEMS.length : LEGAL_CHECK_ITEMS.filter((it) => checklist[it.key]).length;
  const allLegalChecked = checkedCount === LEGAL_CHECK_ITEMS.length;
  const currentClause = CLAUSE_PRESETS.find((c) => c.key === clausePreset) || CLAUSE_PRESETS[0];

  const setMode = (nextMode: ContractTemplateMode) =>
    onProfileUpdated(saveContractProfile(contractId, { contractTemplateMode: nextMode }));

  const setPreset = (nextPreset: ClausePreset) =>
    onProfileUpdated(saveContractProfile(contractId, { contractTemplateMode: 'standard', clausePreset: nextPreset }));

  const toggleLegalItem = (key: keyof LegalChecklistState) =>
    remote ? setDraft({ ...checklist, [key]: !checklist[key] }) : onProfileUpdated(saveContractProfile(contractId, { legalChecklist: { ...checklist, [key]: !checklist[key] } }));

  const handleFileChange: React.ChangeEventHandler<HTMLInputElement> = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!allLegalChecked) return onToast('请先完成全部 4 项法务风险核对后再上传双章定稿 PDF', 'warning');
    setUploading(true);
    try {
      const res = await uploadCountersignedPdf(contractId, file, checklist);
      if (remote) onProfileUpdated({ ...profile, countersignedPdfKey: res.data.fileKey });
      else onProfileUpdated(saveContractProfile(contractId, {
        contractTemplateMode: 'party_a_custom',
        legalChecklist: checklist,
        countersignedPdfKey: res.data.fileKey,
        countersignedFileName: res.data.fileName,
        countersignedUploadedAt: res.data.uploadedAt,
      }));
      onToast('双章定稿 PDF 已归档', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF 归档上传失败', 'error');
    } finally { setUploading(false); }
  };

  const handlePreviewPdf = async () => {
    setPreviewing(true);
    try {
      const url = await openCountersignedPdfPreview(contractId);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'PDF 预览失败', 'error');
    } finally { setPreviewing(false); }
  };

  const handleDownloadPdf = async () => {
    if (!canDownload) return onToast('当前账号暂不支持下载，可在线预览', 'warning');
    try {
      await downloadCountersignedPdf(contractId, profile.countersignedFileName || `${contractCode}_甲方非标双章定稿.pdf`);
      onToast('已开始下载双章定稿 PDF', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '下载失败', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
        <div className="inline-flex items-center gap-1 rounded-lg bg-[#F3F6FA] p-1">
          {([
            ['standard', '我司标准制式', FileSignature],
            ['party_a_custom', '甲方非标合同', ShieldCheck],
          ] as const).filter(([v]) => !remote || v === templateMode).map(([val, label, Icon]) => (
            <button
              key={val}
              type="button"
              disabled={remote} onClick={() => setMode(val)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition ${
                templateMode === val
                  ? 'bg-white font-semibold text-[#1D46B8] shadow-sm ring-1 ring-[#C7D8FE]'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />{label}
            </button>
          ))}
        </div>

        <span
          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ${
            templateMode === 'party_a_custom'
              ? profile.countersignedPdfKey
                ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                : 'bg-amber-50 text-[#B45309] ring-amber-200'
              : sealSnapshot
              ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
              : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
          }`}
        >
          {templateMode === 'party_a_custom'
            ? profile.countersignedPdfKey ? '双章定稿已归档' : `法务核对 ${checkedCount}/4`
            : sealSnapshot ? `已用印 · ${sealSnapshot.verifyCode}` : '待电子用印'}
        </span>
      </div>

      <AnimatePresence mode="wait">
        {templateMode === 'standard' ? (
          <motion.div
            key="standard"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11.5px] font-medium text-slate-500">条款预设</span>
              {CLAUSE_PRESETS.filter(p => !remote || p.key === clausePreset).map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={remote} onClick={() => setPreset(preset.key)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    clausePreset === preset.key
                      ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                      : 'bg-[#F8FAFC] text-slate-600 ring-1 ring-[#E2E8F0] hover:bg-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-3 rounded-lg bg-[#F8FAFD] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-800">{currentClause.label}要点</div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-slate-600">
                  {currentClause.highlights.map((h) => (
                    <span key={h} className="inline-flex items-center gap-1">
                      <FileCheck2 className="h-3 w-3 text-[#2356D8]" />{h}
                    </span>
                  ))}
                </div>
              </div>
              <button type="button" onClick={onOpenStandardPreview} className="oa-btn-brand h-9 shrink-0 px-3.5 text-xs">
                <FileSignature className="h-3.5 w-3.5" />
                {sealSnapshot ? '查看签章定稿' : '预览制式合同并盖章'}
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="party_a_custom"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="space-y-3.5"
          >
            <div className="space-y-1.5">
              <div className="text-[11.5px] font-semibold text-slate-700">
                法务核对
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {LEGAL_CHECK_ITEMS.map((item) => {
                  const checked = archived || checklist[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={archived} onClick={() => toggleLegalItem(item.key)}
                      className={`flex items-start gap-2 rounded-lg px-3 py-2 text-left text-[11.5px] transition ${
                        checked
                          ? 'bg-emerald-50/70 font-medium text-[#0F8A5F] ring-1 ring-emerald-200/80'
                          : 'bg-[#F8FAFC] text-slate-600 ring-1 ring-[#E2E8F0] hover:bg-white'
                      }`}
                    >
                      {checked
                        ? <CheckSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                        : <Square className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-[#EDF2F7] pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900">
                  {profile.countersignedFileName || `${contractCode}_甲方非标双章定稿.pdf`}
                </div>
                <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                  {profile.countersignedPdfKey
                    ? profile.countersignedUploadedAt ? `归档时间 ${profile.countersignedUploadedAt}` : '已归档'
                    : allLegalChecked ? '请上传双方盖章定稿 PDF' : `尚有 ${4 - checkedCount} 项待勾选确认`}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fileInputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={handleFileChange} />
                <button
                  type="button"
                  hidden={archived} disabled={archived || !allLegalChecked || uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className={archived ? 'hidden' : 'oa-btn-brand h-8 px-3 text-xs'}
                >
                  <Upload className="h-3.5 w-3.5" />
                  {uploading ? '上传中...' : profile.countersignedPdfKey ? '重新上传 PDF' : '上传双章 PDF'}
                </button>
                {profile.countersignedPdfKey && (
                  <>
                    <button type="button" disabled={previewing} onClick={handlePreviewPdf} className="oa-btn-subtle h-8 px-3 text-xs">
                      <Eye className="h-3.5 w-3.5" />{previewing ? '加载中...' : '预览'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      className={`oa-btn-ghost h-8 px-3 text-xs ${!canDownload ? 'cursor-not-allowed opacity-60' : ''}`}
                    >
                      <Download className="h-3.5 w-3.5" />{canDownload ? '下载' : '禁下载'}
                    </button>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
