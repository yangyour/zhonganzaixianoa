import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Input, Select } from 'antd';
import {
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  CloudOff,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { useOAStore } from '@/store/OAStoreContext';
import { enqueueOfflineAction } from '@/utils/offlineFieldQueue';
import { FINANCE_WORKSPACE_ENDPOINTS } from '@/services/api/financeWorkspace.api';
import { API_MODE } from '@/services/http';
import { commitFieldMemo, extractFieldMemo, type FieldMemoDraft } from '@/services/api/financeWorkspace.api';
import type { DailyReportRow } from '@/mock/businessData';
import { getTodayStr } from '@/utils/date';

interface FieldQuickMemoDrawerProps {
  open: boolean;
  onClose: () => void;
  defaultDate?: string;
  onCommitted?: (createdReport?: DailyReportRow) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex?: number; results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SAMPLE_MEMOS = [
  '今天上午现场拜访华强智造信息中心梁主任，确认数据中心双活二期核心交换机配置，要求下周二前提交终版报价单，预计月底前走合同用印。',
  '下午去迈瑞医疗和张经理做零信任二期方案交流，客户认可高可用方案但预算偏紧，下一步周四带售前补一次原厂特价测算。',
];

export const FieldQuickMemoDrawer: React.FC<FieldQuickMemoDrawerProps> = ({
  open,
  onClose,
  defaultDate,
  onCommitted,
}) => {
  const { visibleCustomers, visibleProjects, user, addDailyReport, updateProject, pushToast } = useOAStore();
  const [rawText, setRawText] = useState('');
  const [listening, setListening] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [draft, setDraft] = useState<FieldMemoDraft | null>(null);
  const [resultError, setResultError] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const extractId = useRef(0);
  const [extractedText, setExtractedText] = useState('');
  const draftOutdated = Boolean(draft && rawText.trim() !== extractedText);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (open) {
      return () => {
        extractId.current += 1;
        const recorder = recRef.current;
        recRef.current = null;
        recorder?.stop();
      };
    }
    setExtracting(false);
    setExtractedText('');

    setListening(false);
    setRawText('');
    setDraft(null);
    setResultError(false);
  }, [open]);

  const currentStep = extracting ? 2 : draft && !draftOutdated ? 3 : 1;

  const toggleVoiceInput = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return pushToast('当前浏览器不支持语音听写，请直接输入或用手机键盘听写', 'info');
    try {
      const rec = new Ctor();
      rec.lang = 'zh-CN';
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (event) => {
        if (recRef.current !== rec) return;
        const chunks: string[] = [];
        for (let i = event.resultIndex ?? 0; i < event.results.length; i += 1) {
          const t = event.results[i]?.[0]?.transcript;
          if (t) chunks.push(t);
        }
        if (chunks.length) setRawText((prev) => `${prev ? `${prev} ` : ''}${chunks.join('')}`.trim());
      };
      rec.onerror = () => {
        if (recRef.current !== rec) return;
        setListening(false);
        pushToast('语音听写中断，请重试或手动输入', 'warning');
      };
      rec.onend = () => {
        if (recRef.current !== rec) return;
        recRef.current = null;
        setListening(false);
      };
      recRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      pushToast('未能启动麦克风，请检查浏览器权限', 'warning');
    }
  };

  const handleExtract = async () => {
    if (extracting || committing || listening) return;
    if (!rawText.trim()) {
      pushToast('请先口述或输入外勤拜访内容', 'warning');
      return;
    }
    const request = ++extractId.current;
    setExtracting(true);
    try {
      const res = await extractFieldMemo(rawText, { customers: visibleCustomers, projects: visibleProjects });
      if (request !== extractId.current) return;
      const next = res.data;
      if (defaultDate) next.dailyReportDraft.date = defaultDate;
      setDraft(next);
      setExtractedText(rawText.trim());
      setResultError(false);
    } catch (err) {
      if (request === extractId.current) pushToast(err instanceof Error ? err.message : '整理纪要失败', 'error');
    } finally {
      if (request === extractId.current) setExtracting(false);
    }
  };

  const handleCommit = async () => {
    if (!draft || committing || extracting || draftOutdated || listening) return;
    if (!draft.dailyReportDraft.result.trim()) {
      setResultError(true);
      pushToast('请补全工作结果', 'warning');
      return;
    }
    setResultError(false);
    setCommitting(true);
    try {
      if (API_MODE === 'remote' && !navigator.onLine && user?.id) {
        await enqueueOfflineAction({ userId: user.id, actionType: 'field_note',
          endpoint: FINANCE_WORKSPACE_ENDPOINTS.fieldMemoCommit, payload: { rawText, ...draft } });
        pushToast('已暂存，联网后提交', 'success');
        onClose();
        return;
      }
      const res = await commitFieldMemo({ rawText, ...draft });
      const dateStr = draft.dailyReportDraft.date || getTodayStr();
      const dayNum = Number(dateStr.slice(8, 10)) || new Date().getDate();
      const localReport: DailyReportRow = {
        id: res.data.dailyReport?.id || res.data.dailyReportId || `dr-${Date.now()}`,
        code: res.data.dailyReport?.code || `RB-${dateStr.replace(/-/g, '')}-${String(Math.floor(Math.random() * 89 + 10))}`,
        day: dayNum,
        date: dateStr,
        owner: user?.name || '王海洋',
        dept: user?.department || '销售一部（政企与制造）',
        workType: draft.dailyReportDraft.workType,
        workMode: draft.dailyReportDraft.workMode,
        customerShort: draft.dailyReportDraft.customerShort || '客户拜访',
        plan: draft.dailyReportDraft.plan,
        result: draft.dailyReportDraft.result,
        status: draft.dailyReportDraft.status,
        reviewed: false,
        readByOwner: false,
      };
      if (API_MODE !== 'remote') {
        addDailyReport(localReport);
        if (draft.projectPatch.projectId) {
          updateProject(draft.projectPatch.projectId, {
            lastFollowAt: dateStr,
            strategyPlan: draft.projectPatch.nextStep || undefined,
          });
        }
      }
      pushToast('日报已提交', 'success');
      onCommitted?.(localReport);
      onClose();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '同步保存失败', 'error');
    } finally {
      setCommitting(false);
    }
  };

  const patchReport = (patch: Partial<FieldMemoDraft['dailyReportDraft']>) =>
    setDraft((prev) => (prev ? { ...prev, dailyReportDraft: { ...prev.dailyReportDraft, ...patch } } : prev));
  const patchFollow = (patch: Partial<FieldMemoDraft['customerFollowDraft']>) =>
    setDraft((prev) => (prev ? { ...prev, customerFollowDraft: { ...prev.customerFollowDraft, ...patch } } : prev));
  const patchProject = (patch: Partial<FieldMemoDraft['projectPatch']>) =>
    setDraft((prev) => (prev ? { ...prev, projectPatch: { ...prev.projectPatch, ...patch } } : prev));

  return (
    <Drawer
      open={open}
      onClose={() => !committing && onClose()}
      title="外勤速记"
      tone="brand"
      widthClass="max-w-2xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span role="status" className="text-xs text-slate-600">
            {listening ? '请先停止听写' : draftOutdated ? '内容已修改，请重新提取' : draft ? '请核对工作结果' : <span className="hidden sm:inline">Ctrl + Enter 提取纪要</span>}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" disabled={committing} onClick={onClose} className="oa-btn-ghost h-10 text-xs sm:h-8">取消</button>
            {draft && !draftOutdated ? (
              <button
                type="button"
                disabled={committing || extracting || listening}
                onClick={() => void handleCommit()}
                className="oa-btn-brand h-10 text-xs sm:h-8 active:scale-[0.98]"
              >
                {committing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                <span>{committing ? '提交中...' : '一次提交'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={extracting || listening || !rawText.trim()}
                onClick={() => void handleExtract()}
                className="oa-btn-brand h-10 text-xs sm:h-8 active:scale-[0.98] disabled:opacity-45"
              >
                {extracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span>{extracting ? '整理中...' : draftOutdated ? '重新提取' : '提取纪要'}</span>
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <AnimatePresence initial={false}>
          {!isOnline && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div className="flex items-center gap-2 rounded-xl border border-[#FBC882] bg-gradient-to-r from-[#FFFDF5] to-[#FEF3C7]/60 px-3.5 py-2 text-xs font-medium text-[#9A3412]">
                <CloudOff className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                <span>当前离线，提交后暂存本机，联网后再同步。</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 轻量三步进度条 */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-xs">
          {[
            { step: 1, label: '输入拜访经过' },
            { step: 2, label: '整理纪要' },
            { step: 3, label: '核对并提交' },
          ].map((item, idx) => {
            const done = currentStep > item.step;
            const active = currentStep === item.step;
            return (
              <React.Fragment key={item.step}>
                <div className="flex min-w-0 items-center gap-1.5">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] font-bold tabular-nums transition-colors ${
                      done
                        ? 'bg-[#0F8A5F] text-white'
                        : active
                        ? 'bg-[#2356D8] text-white'
                        : 'bg-[#EEF2F7] text-slate-400'
                    }`}
                  >
                    {done ? <Check className="h-3 w-3 stroke-[2.8]" /> : item.step}
                  </span>
                  <span
                    className={`truncate text-[11.5px] ${
                      done
                        ? 'font-medium text-[#0F8A5F]'
                        : active
                        ? 'font-semibold text-slate-900'
                        : 'text-slate-400'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
                {idx < 2 && (
                  <span
                    aria-hidden="true"
                    className={`h-px flex-1 transition-colors ${
                      currentStep > item.step ? 'bg-[#0F8A5F]/50' : 'bg-[#E2E8F0]'
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>

        <DrawerSection
          title="拜访口述或粘贴"
          icon={<Mic className="h-3.5 w-3.5" />}
          tone="brand"
          extra={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-pressed={listening}
                disabled={committing || extracting}
                onClick={toggleVoiceInput}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg sm:h-7 px-2.5 text-[11.5px] font-medium transition active:scale-[0.98] ${
                  listening
                    ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-300'
                    : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#DCE7FF]'
                }`}
              >
                {listening ? (
                  <>
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[#DC2626]" />
                    <MicOff className="h-3.5 w-3.5" />
                    <span>停止听写</span>
                  </>
                ) : (
                  <>
                    <Mic className="h-3.5 w-3.5" />
                    <span>语音听写</span>
                  </>
                )}
              </button>
              {draft && !draftOutdated && (
                <button
                  type="button"
                  disabled={extracting || committing || listening}
                  onClick={() => void handleExtract()}
                  className="oa-btn-subtle h-7 px-2.5 text-[11px] active:scale-[0.98]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>重新提取</span>
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-2.5 text-xs">
            <Input.TextArea
              aria-label="拜访经过"
              readOnly={extracting || committing}
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey) && e.key === 'Enter' && rawText.trim() && !extracting) {
                  e.preventDefault();
                  void handleExtract();
                }
              }}
              placeholder="例如：今天上午拜访华强智造梁主任，确认双活交换机配置，下周二前报终版价，预计月底签约。"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {SAMPLE_MEMOS.map((sample, idx) => (
                  <button
                    key={idx}
                    type="button"
                    disabled={committing || extracting || listening}
                    onClick={() => setRawText(sample)}
                    className="max-w-full truncate rounded-full bg-[#F3F6FA] px-2.5 py-1 text-[11px] text-slate-600 ring-1 ring-inset ring-[#E2E8F0] transition hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                  >
                    示例 {idx + 1}：{sample.slice(0, 16)}…
                  </button>
                ))}
              </div>
              <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums text-slate-400">
                <span>{rawText.length} 字</span>
                {rawText && (
                  <button
                    type="button"
                    disabled={committing || extracting || listening}
                    onClick={() => {
                      setRawText('');
                      setDraft(null);
                      setResultError(false);
                    }}
                    className="text-slate-500 hover:text-slate-800"
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
          </div>
        </DrawerSection>

        <AnimatePresence mode="wait">
          {extracting && !draft && (
            <motion.div
              key="memo-skeleton"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-3"
              aria-busy="true"
              aria-label="正在提取纪要"
            >
              {[1, 2, 3].map((i) => (
                <div key={i} className="rounded-xl border border-[#DCE4F0] bg-white p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <span className="oa-skeleton h-5 w-5 rounded-md" />
                    <span className="oa-skeleton h-4 w-24 rounded" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <span className="oa-skeleton h-8 rounded-lg" />
                    <span className="oa-skeleton h-8 rounded-lg" />
                  </div>
                </div>
              ))}
            </motion.div>
          )}

          {draft && (
            <motion.div
              key="memo-preview"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-3.5"
            >
              <DrawerSection
                title="1. 工作日报"
                icon={<ClipboardList className="h-3.5 w-3.5" />}
                tone="brand"
                badge={
                  <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                    {draft.dailyReportDraft.date}
                  </span>
                }
              >
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">日期</label>
                    <input type="date" value={draft.dailyReportDraft.date} onChange={(e) => patchReport({ date: e.target.value })} className="oa-input tabular-nums" />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">工作类型</label>
                    <select value={draft.dailyReportDraft.workType} onChange={(e) => patchReport({ workType: e.target.value as DailyReportRow['workType'] })} className="oa-input">
                      {(['客户拜访', '方案交流', '商务谈判', '客户经营', '项目交付', '内部协同'] as const).map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">工作方式</label>
                    <select value={draft.dailyReportDraft.workMode} onChange={(e) => patchReport({ workMode: e.target.value as DailyReportRow['workMode'] })} className="oa-input">
                      {(['现场上门', '远程会议', '电话沟通', '驻场实施'] as const).map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <div className="mb-1 flex items-center justify-between">
                      <label className="font-medium text-slate-600">工作结果 *</label>
                      {resultError && <span className="text-[11px] font-medium text-[#DC2626]">请填写工作结果</span>}
                    </div>
                    <Input.TextArea
                      aria-label="工作结果"
                      aria-required="true"
                      rows={2}
                      status={resultError ? 'error' : undefined}
                      value={draft.dailyReportDraft.result}
                      onChange={(e) => {
                        setResultError(false);
                        patchReport({ result: e.target.value });
                      }}
                    />
                  </div>
                </div>
              </DrawerSection>

              <DrawerSection
                title="2. 客户跟进"
                icon={<Building2 className="h-3.5 w-3.5" />}
                tone="emerald"
                badge={
                  draft.customerFollowDraft.customerId ? (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F]">
                      已关联档案
                    </span>
                  ) : null
                }
              >
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">关联客户</label>
                    <Select
                      showSearch
                      allowClear
                      optionFilterProp="label"
                      className="w-full"
                      placeholder={draft.customerFollowDraft.customerName}
                      value={draft.customerFollowDraft.customerId}
                      onChange={(val) => {
                        const hit = visibleCustomers.find((c) => c.id === val);
                        patchReport({ customerId: hit?.id, customerShort: hit?.shortName || hit?.name || draft.dailyReportDraft.customerShort });
                        patchFollow({ customerId: hit?.id, customerName: hit?.name || draft.customerFollowDraft.customerName });
                      }}
                      options={visibleCustomers.map((c) => ({ value: c.id, label: `${c.shortName || c.name} · ${c.name}` }))}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">对接联系人</label>
                    <Input value={draft.customerFollowDraft.contactName} onChange={(e) => patchFollow({ contactName: e.target.value })} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-medium text-slate-600">跟进纪要</label>
                    <Input.TextArea rows={2} value={draft.customerFollowDraft.content} onChange={(e) => patchFollow({ content: e.target.value })} />
                  </div>
                </div>
              </DrawerSection>

              <DrawerSection
                title="3. 商机进展与下一步"
                icon={<Briefcase className="h-3.5 w-3.5" />}
                tone="indigo"
                badge={
                  draft.projectPatch.projectId ? (
                    <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#4338CA]">
                      已关联商机
                    </span>
                  ) : null
                }
              >
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">关联商机项目</label>
                    <Select
                      showSearch
                      allowClear
                      optionFilterProp="label"
                      className="w-full"
                      placeholder={draft.projectPatch.projectName || '选择关联商机'}
                      value={draft.projectPatch.projectId}
                      onChange={(val) => {
                        const hit = visibleProjects.find((p) => p.id === val);
                        patchProject({ projectId: hit?.id, projectName: hit?.name || draft.projectPatch.projectName });
                      }}
                      options={visibleProjects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` }))}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-medium text-slate-600">建议阶段</label>
                    <Input value={draft.projectPatch.stageHint} onChange={(e) => patchProject({ stageHint: e.target.value })} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block font-medium text-slate-600">下一步行动</label>
                    <Input value={draft.projectPatch.nextStep} onChange={(e) => patchProject({ nextStep: e.target.value })} />
                  </div>
                </div>
              </DrawerSection>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Drawer>
  );
};
