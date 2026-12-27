import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Input, Select } from 'antd';
import { Briefcase, Building2, CheckCircle2, ClipboardList, Loader2, Mic, MicOff, Sparkles } from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { useOAStore } from '@/store/OAStoreContext';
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
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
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
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    if (open) return;
    recRef.current?.stop();
    setListening(false);
    setRawText('');
    setDraft(null);
  }, [open]);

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
        const chunks: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const t = event.results[i]?.[0]?.transcript;
          if (t) chunks.push(t);
        }
        if (chunks.length) setRawText((prev) => `${prev ? `${prev} ` : ''}${chunks.join('')}`.trim());
      };
      rec.onerror = () => { setListening(false); pushToast('语音听写中断，请重试或手动输入', 'warning'); };
      rec.onend = () => setListening(false);
      recRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      pushToast('未能启动麦克风，请检查浏览器权限', 'warning');
    }
  };

  const handleExtract = async () => {
    if (!rawText.trim()) {
      pushToast('请先口述或输入外勤拜访内容', 'warning');
      return;
    }
    setExtracting(true);
    try {
      const res = await extractFieldMemo(rawText, { customers: visibleCustomers, projects: visibleProjects });
      const next = res.data;
      if (defaultDate) next.dailyReportDraft.date = defaultDate;
      setDraft(next);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '整理纪要失败', 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleCommit = async () => {
    if (!draft) return;
    if (!draft.dailyReportDraft.result.trim()) {
      pushToast('请补全工作结果', 'warning');
      return;
    }
    setCommitting(true);
    try {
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
      pushToast('已同步写入工作日报、客户跟进与商机进展', 'success');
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
      title="外勤 15 秒速记"
      badge={<span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">三处一次同步</span>}
      tone="brand"
      widthClass="max-w-2xl"
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-[11.5px] text-slate-500">
            {draft ? '核对后一次写入日报、客户与商机' : '口述或输入拜访经过，点击整理纪要'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={committing} onClick={onClose} className="oa-btn-ghost h-8 text-xs">取消</button>
            {draft ? (
              <button type="button" disabled={committing} onClick={() => void handleCommit()} className="oa-btn-brand h-8 text-xs">
                {committing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                <span>{committing ? '同步中...' : '确认同步'}</span>
              </button>
            ) : (
              <button type="button" disabled={extracting || !rawText.trim()} onClick={() => void handleExtract()} className="oa-btn-brand h-8 text-xs disabled:opacity-45">
                {extracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                <span>{extracting ? '整理中...' : '整理纪要'}</span>
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <DrawerSection
          title="拜访口述输入"
          icon={<Mic className="h-3.5 w-3.5" />}
          tone="brand"
          extra={
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-medium transition ${
                  listening ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-300' : 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#DCE7FF]'
                }`}
              >
                {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                <span>{listening ? '停止听写' : '语音听写'}</span>
              </button>
              {draft && (
                <button type="button" disabled={extracting} onClick={() => void handleExtract()} className="oa-btn-subtle h-7 px-2.5 text-[11px]">
                  重新整理
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-2.5 text-xs">
            <Input.TextArea
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="例如：今天上午拜访华强智造梁主任，确认双活交换机配置，下周二前报终版价，预计月底签约。"
            />
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_MEMOS.map((sample, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setRawText(sample)}
                  className="rounded-full bg-[#F3F6FA] px-2.5 py-1 text-[11px] text-slate-600 ring-1 ring-inset ring-[#E2E8F0] transition hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                >
                  示例 {idx + 1}：{sample.slice(0, 18)}…
                </button>
              ))}
            </div>
          </div>
        </DrawerSection>

        <AnimatePresence>
          {draft && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.22 }} className="space-y-3.5">
              <DrawerSection title="1. 工作日报" icon={<ClipboardList className="h-3.5 w-3.5" />} tone="brand">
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
                    <label className="mb-1 block font-medium text-slate-600">工作结果</label>
                    <Input.TextArea rows={2} value={draft.dailyReportDraft.result} onChange={(e) => patchReport({ result: e.target.value })} />
                  </div>
                </div>
              </DrawerSection>

              <DrawerSection title="2. 客户跟进" icon={<Building2 className="h-3.5 w-3.5" />} tone="emerald">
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

              <DrawerSection title="3. 商机进展与下一步" icon={<Briefcase className="h-3.5 w-3.5" />} tone="indigo">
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
