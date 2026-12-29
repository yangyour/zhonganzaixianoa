import React, { useEffect, useState } from 'react';
import { FileText, FlaskConical, Upload, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { IS_DMP } from '@/config/productLine';
import { VendorSelect } from '@/components/ui/OverlayFormKit';
import { listChannels } from '@/services/api/assetChannel.api';
import {
  advanceTestWorkorderStage,
  createTestWorkorder,
  listProjectLoans,
  TEST_WORKORDER_STAGES,
  type ProjectLoanRecord,
  type TechTestWorkorder,
  type TestWorkorderResult,
  type TestWorkorderStage,
} from '@/services/api/projectLoan.api';
import { getTodayStr } from '@/utils/date';

const BRAND_OPTIONS = ['深信服', '华为', 'IP-guard', '长亭', '文亭', '天融信', '安恒'];
const CHANNEL_OPTIONS = [
  '神州数码（深圳）系统集成有限公司',
  '广州云帆数科信息技术有限公司',
  '上海华信智联网络科技有限公司',
  '北京中科安盾系统工程有限公司',
  '成都锦程数安科技有限公司',
];

export const CreateTestWorkorderModal: React.FC<{
  open: boolean;
  onClose: () => void;
  defaultTechOwner: string;
  onCreated: (wo: TechTestWorkorder) => void;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}> = ({ open, onClose, defaultTechOwner, onCreated, onNotify }) => {
  const [submitting, setSubmitting] = useState(false);
  const [channelOptions, setChannelOptions] = useState<string[]>(CHANNEL_OPTIONS);
  const [loanOptions, setLoanOptions] = useState<ProjectLoanRecord[]>([]);
  const [linkedLoanId, setLinkedLoanId] = useState('');
  const [project, setProject] = useState('');
  const [channel, setChannel] = useState(CHANNEL_OPTIONS[0]);
  const [customer, setCustomer] = useState('');
  const [brand, setBrand] = useState('深信服');
  const [productLine, setProductLine] = useState('下一代防火墙 AF');
  const [pm, setPm] = useState('赵建国');
  const [tech, setTech] = useState(defaultTechOwner || '何志伟');
  const [salesOwner, setSalesOwner] = useState('陈志远');
  const [presalesOwner, setPresalesOwner] = useState('李嘉豪');
  const [planStart, setPlanStart] = useState(getTodayStr());
  const [planEnd, setPlanEnd] = useState(() => {
    const d = new Date(getTodayStr());
    d.setDate(d.getDate() + 10);
    return d.toISOString().slice(0, 10);
  });
  const [plannedDays, setPlannedDays] = useState('3');

  useEffect(() => {
    if (!open) return;
    setLinkedLoanId('');
    setProject('');
    setCustomer('');
    setBrand('深信服');
    setProductLine('下一代防火墙 AF');
    setTech(defaultTechOwner || '何志伟');
    setPlanStart(getTodayStr());
    const d = new Date(getTodayStr());
    d.setDate(d.getDate() + 10);
    setPlanEnd(d.toISOString().slice(0, 10));
    setPlannedDays('3');
    void listChannels({ pageSize: 200 })
      .then((res) => {
        if (res.items.length > 0) {
          const names = res.items.map((c) => c.name);
          setChannelOptions(names);
          setChannel((prev) => (names.includes(prev) ? prev : names[0]));
        }
      })
      .catch(() => {});
    void listProjectLoans()
      .then((res) => setLoanOptions(res.allItems.filter((l) => l.stage !== '已作废')))
      .catch(() => {});
  }, [open, defaultTechOwner]);

  const handleSelectLoan = (loanId: string) => {
    setLinkedLoanId(loanId);
    const matched = loanOptions.find((l) => l.id === loanId);
    if (!matched) return;
    setProject(matched.projectName);
    setChannel(matched.channelName);
    setCustomer(matched.customerName);
    setBrand(matched.vendorBrand);
    setProductLine(matched.items[0]?.productLine || matched.vendorBrand);
    setSalesOwner(matched.ownerName || '陈志远');
    setPresalesOwner(matched.presalesName || '李嘉豪');
    if (matched.aftersalesOwner) setTech(matched.aftersalesOwner);
  };

  const handleSubmit = async () => {
    if (submitting) return;
    if (!project.trim() || !customer.trim()) {
      onNotify('请填写项目名称与最终客户', 'warning');
      return;
    }
    if (planStart && planEnd && planEnd < planStart) {
      onNotify('计划结束日期不能早于开始日期', 'warning');
      return;
    }
    if (Number(plannedDays) <= 0) {
      onNotify('计划人天须大于 0', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const matchedLoan = IS_DMP ? loanOptions.find((l) => l.id === linkedLoanId) : undefined;
      const created = await createTestWorkorder({
        loanId: matchedLoan?.id,
        loanNo: matchedLoan?.loanNo,
        projectName: project.trim(),
        channelName: IS_DMP ? channel : '',
        customerName: customer.trim(),
        vendorBrand: brand,
        productLine: productLine.trim() || brand,
        pmName: pm.trim() || '赵建国',
        techOwner: tech.trim() || '何志伟',
        salesOwner: salesOwner.trim() || '陈志远',
        presalesOwner: presalesOwner.trim() || '李嘉豪',
        planStartDate: planStart,
        planEndDate: planEnd,
        plannedManDays: Math.max(0.5, Number(plannedDays) || 2),
      });
      setLinkedLoanId('');
      setProject('');
      setCustomer('');
      onCreated(created);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '创建失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!submitting) onClose(); }}
      title="新增技术测试工单"
      icon={<FlaskConical className="h-4 w-4" />}
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button type="button" disabled={submitting} onClick={onClose} className="oa-btn-ghost text-xs">取消</button>
          <button type="button" disabled={submitting} onClick={() => void handleSubmit()} className="oa-btn-brand text-xs">
            {submitting ? '创建中...' : '确认创建'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
        {IS_DMP && (
          <div className="sm:col-span-2">
            <label className="mb-1 block font-medium text-slate-700">关联借测单</label>
            <select aria-label="关联借测单" value={linkedLoanId} onChange={(e) => handleSelectLoan(e.target.value)} className="oa-input">
              <option value="">不关联借测单</option>
              {loanOptions.map((l) => (
                <option key={l.id} value={l.id}>{l.loanNo} · {l.projectName}</option>
              ))}
            </select>
          </div>
        )}
        <div className="sm:col-span-2">
          <label className="mb-1 block font-medium text-slate-700">项目名称 <span className="text-[#DC2626]">*</span></label>
          <input aria-label="项目名称" value={project} onChange={(e) => setProject(e.target.value)} placeholder="填写测试项目名称" className="oa-input" />
        </div>
        {IS_DMP && (
          <div>
            <label className="mb-1 block font-medium text-slate-700">关联渠道</label>
            <select aria-label="关联渠道" value={channel} onChange={(e) => setChannel(e.target.value)} className="oa-input">
              {channelOptions.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        )}
        <div className={IS_DMP ? '' : 'sm:col-span-2'}>
          <label className="mb-1 block font-medium text-slate-700">{IS_DMP ? '最终客户' : '客户名称'} <span className="text-[#DC2626]">*</span></label>
          <input aria-label={IS_DMP ? '最终客户' : '客户名称'} value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder={IS_DMP ? '填写终端客户' : '填写客户名称'} className="oa-input" />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">原厂品牌</label>
          <VendorSelect ariaLabel="原厂品牌" value={brand} brands={BRAND_OPTIONS} onChange={setBrand} />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">产品线</label>
          <input aria-label="产品线" value={productLine} onChange={(e) => setProductLine(e.target.value)} className="oa-input" />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">项目经理</label>
          <input aria-label="项目经理" value={pm} onChange={(e) => setPm(e.target.value)} className="oa-input" />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">技术支持人</label>
          <input aria-label="技术支持人" value={tech} onChange={(e) => setTech(e.target.value)} className="oa-input" />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">销售负责人</label>
          <input aria-label="销售负责人" value={salesOwner} onChange={(e) => setSalesOwner(e.target.value)} className="oa-input" />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">售前工程师</label>
          <input aria-label="售前工程师" value={presalesOwner} onChange={(e) => setPresalesOwner(e.target.value)} className="oa-input" />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">计划开始</label>
          <input aria-label="计划开始" type="date" value={planStart} onChange={(e) => setPlanStart(e.target.value)} className="oa-input tabular-nums" />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">计划结束</label>
          <input aria-label="计划结束" type="date" min={planStart || undefined} aria-invalid={Boolean(planStart && planEnd && planEnd < planStart)} value={planEnd} onChange={(e) => setPlanEnd(e.target.value)} className="oa-input tabular-nums" />
          {planStart && planEnd && planEnd < planStart && <div role="alert" className="mt-1 text-xs text-[#DC2626]">结束日期不能早于开始日期</div>}
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block font-medium text-slate-700">计划投入人天</label>
          <input aria-label="计划投入人天" type="number" step="0.5" min={0.5} value={plannedDays} onChange={(e) => setPlannedDays(e.target.value)} className="oa-input tabular-nums" />
        </div>
      </div>
    </Modal>
  );
};

export const TestWorkorderReportModal: React.FC<{
  row: TechTestWorkorder | null;
  onClose: () => void;
  onUpdated: (wo: TechTestWorkorder) => void;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}> = ({ row, onClose, onUpdated, onNotify }) => {
  const [submitting, setSubmitting] = useState(false);
  const [nextStage, setNextStage] = useState<TestWorkorderStage>('技术测试');
  const [result, setResult] = useState<TestWorkorderResult>('进行中');
  const [actualStart, setActualStart] = useState('');
  const [actualEnd, setActualEnd] = useState('');
  const [actualDays, setActualDays] = useState('0');
  const [summary, setSummary] = useState('');
  const [reportFileName, setReportFileName] = useState('');

  useEffect(() => {
    if (!row) return;
    const curIdx = TEST_WORKORDER_STAGES.indexOf(row.stage);
    setNextStage(TEST_WORKORDER_STAGES[Math.min(TEST_WORKORDER_STAGES.length - 1, curIdx + 1)]);
    setResult(row.testResult);
    setActualStart(row.actualStartDate || getTodayStr());
    setActualEnd(row.actualEndDate || '');
    setActualDays(String(row.actualManDays || row.plannedManDays || 1));
    setSummary(row.reportSummary || '');
    setReportFileName(row.reportFileName || '');
  }, [row]);

  const handleSave = async () => {
    if (!row || submitting) return;
    if (actualStart && actualEnd && actualEnd < actualStart) {
      onNotify('实际结束日期不能早于开始日期', 'warning');
      return;
    }
    if (Number(actualDays) < 0) {
      onNotify('实际投入人天不能为负数', 'warning');
      return;
    }
    if (nextStage === '完成' && result === '进行中') {
      onNotify('推进至「完成」阶段前，请选择测试成功或测试失败', 'warning');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await advanceTestWorkorderStage(row.id, {
        nextStage,
        testResult: result,
        actualStartDate: actualStart || undefined,
        actualEndDate: actualEnd || undefined,
        actualManDays: Math.max(0, Number(actualDays) || 0),
        reportSummary: summary.trim(),
        reportFileName: reportFileName.trim() || undefined,
      });
      onUpdated(updated);
      onClose();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(row)}
      onClose={() => { if (!submitting) onClose(); }}
      title={row ? `更新测试进度 · ${row.code}` : '更新测试进度'}
      icon={<FileText className="h-4 w-4" />}
      maxWidthClass="max-w-lg"
      footer={
        <>
          <button type="button" disabled={submitting} onClick={onClose} className="oa-btn-ghost text-xs">取消</button>
          <button type="button" disabled={submitting} onClick={() => void handleSave()} className="oa-btn-brand text-xs">
            {submitting ? '保存中...' : '保存更新'}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
        <div>
          <label className="mb-1 block font-medium text-slate-700">目标阶段</label>
          <select aria-label="目标阶段" value={nextStage} onChange={(e) => setNextStage(e.target.value as TestWorkorderStage)} className="oa-input">
            {TEST_WORKORDER_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">测试结果</label>
          <select aria-label="测试结果" value={result} onChange={(e) => setResult(e.target.value as TestWorkorderResult)} className="oa-input">
            <option value="进行中">进行中</option>
            <option value="测试成功">测试成功</option>
            <option value="测试失败">测试失败</option>
          </select>
          {nextStage === '完成' && result === '进行中' && <div role="status" className="mt-1 text-xs text-[#B45309]">请选择测试成功或测试失败</div>}
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">实际开始日期</label>
          <input aria-label="实际开始日期" type="date" value={actualStart} onChange={(e) => setActualStart(e.target.value)} className="oa-input tabular-nums" />
        </div>
        <div>
          <label className="mb-1 block font-medium text-slate-700">实际结束日期</label>
          <input aria-label="实际结束日期" type="date" min={actualStart || undefined} aria-invalid={Boolean(actualStart && actualEnd && actualEnd < actualStart)} value={actualEnd} onChange={(e) => setActualEnd(e.target.value)} className="oa-input tabular-nums" />
          {actualStart && actualEnd && actualEnd < actualStart && <div role="alert" className="mt-1 text-xs text-[#DC2626]">结束日期不能早于开始日期</div>}
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block font-medium text-slate-700">实际投入人天</label>
          <input aria-label="实际投入人天" type="number" step="0.5" min={0} value={actualDays} onChange={(e) => setActualDays(e.target.value)} className="oa-input tabular-nums" />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block font-medium text-slate-700">测试报告附件</label>
          <div className="flex flex-wrap items-center gap-2">
            <label className={`oa-btn-subtle min-h-9 focus-within:ring-2 focus-within:ring-[#2356D8] px-3 text-xs ${submitting ? 'pointer-events-none opacity-50' : 'cursor-pointer'}`}>
              <Upload className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>{reportFileName ? '更换报告文件' : '上传测试报告'}</span>
              <input
                type="file"
                disabled={submitting}
                accept=".pdf,.doc,.docx,.xlsx,.png,.jpg,.jpeg"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) setReportFileName(file.name);
                  e.target.value = '';
                }}
              />
            </label>
            {reportFileName ? (
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-medium text-[#1D46B8]">
                <FileText className="h-3.5 w-3.5" />
                <span title={reportFileName} className="min-w-0 max-w-[240px] truncate">{reportFileName}</span>
                <button type="button" disabled={submitting} onClick={() => setReportFileName('')} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#2356D8] hover:text-[#DC2626] disabled:opacity-40" aria-label="移除报告">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : (
              <span className="text-[11px] text-slate-400">PDF、Word、Excel 或图片</span>
            )}
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block font-medium text-slate-700">测试报告摘要</label>
          <textarea aria-label="测试报告摘要" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="记录关键指标验证结果与客户反馈" className="oa-input" />
        </div>
      </div>
    </Modal>
  );
};
