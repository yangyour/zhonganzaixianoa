import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FlaskConical,
  Plus,
  Send,
  Stamp,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { ProjectLoanRelatedTabs } from '@/components/commerce/ProjectLoanRelatedTabs';
import { AvatarChip } from '@/components/ui/StripeKit';
import {
  advanceProjectLoanStage,
  createProjectLoanLedger,
  createTestWorkorder,
  listTestWorkorders,
  LOAN_COLLAB_STAGES,
  PROJECT_LOAN_STAGES,
  reviewProjectLoanApproval,
  sealProjectLoan,
  submitProjectLoanApproval,
  urgeProjectLoan,
  type ProjectLoanLedgerType,
  type ProjectLoanRecord,
  type TechTestWorkorder,
} from '@/services/api/projectLoan.api';
import { getTodayStr } from '@/utils/date';

const LEDGER_OPTIONS: ProjectLoanLedgerType[] = [
  '押金收款核销', '付款申请', '厂家借测单', '付款核销',
  '入库单', '出库单', '借测退还', '押金退还核销', '采购退还',
];

interface Props {
  loan: ProjectLoanRecord | null;
  onClose: () => void;
  onUpdated: (updated: ProjectLoanRecord) => void;
  onNotify: (msg: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
  operatorName: string;
  canApprove?: boolean;
}

export const ProjectLoanDetailDrawer: React.FC<Props> = ({
  loan,
  onClose,
  onUpdated,
  onNotify,
  operatorName,
  canApprove = true,
}) => {
  const navigate = useNavigate();
  const ledgerSectionRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [linkedWorkorders, setLinkedWorkorders] = useState<TechTestWorkorder[]>([]);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerType, setLedgerType] = useState<ProjectLoanLedgerType>('押金收款核销');
  const [ledgerRefNo, setLedgerRefNo] = useState('');
  const [ledgerAmount, setLedgerAmount] = useState('');
  const [ledgerSn, setLedgerSn] = useState('');
  const [ledgerNote, setLedgerNote] = useState('');
  const [stageNote, setStageNote] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectComment, setRejectComment] = useState('');

  useEffect(() => {
    if (!loan) return;
    let alive = true;
    setLedgerOpen(false);
    setLedgerRefNo('');
    setLedgerAmount('');
    setLedgerSn('');
    setLedgerNote('');
    setRejectOpen(false);
    setRejectComment('');
    setStageNote('');
    setLinkedWorkorders([]);
    void listTestWorkorders({ loanId: loan.id })
      .then((res) => { if (alive) setLinkedWorkorders(res.items); })
      .catch(() => { if (alive) setLinkedWorkorders([]); });
    return () => { alive = false; };
  }, [loan?.id]);

  if (!loan) {
    return <Drawer open={false} onClose={onClose} title="" children={null} />;
  }

  const approved = loan.approvalStatus === '已通过';
  const isClosedLoan = loan.stage === '完成' || loan.stage === '已作废';
  const depositPendingRefund = Math.max(0, loan.depositReceived - loan.depositRefunded);
  const nextStageLabel = (() => {
    const idx = PROJECT_LOAN_STAGES.indexOf(loan.stage as (typeof PROJECT_LOAN_STAGES)[number]);
    return idx >= 0 && idx < PROJECT_LOAN_STAGES.length - 1 ? PROJECT_LOAN_STAGES[idx + 1] : null;
  })();

  const runAction = async (key: string, fn: () => Promise<ProjectLoanRecord>, msg: string | ((r: ProjectLoanRecord) => string)): Promise<boolean> => {
    if (busy) return false;
    setBusy(key);
    try {
      const updated = await fn();
      onUpdated(updated);
      onNotify(typeof msg === 'function' ? msg(updated) : msg, 'success');
      return true;
    } catch (e) {
      onNotify(e instanceof Error ? e.message : '操作失败', 'warning');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const handleSaveLedger = async () => {
    const amountNum = Number(ledgerAmount) || 0;
    const snList = ledgerSn.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean);
    const isMoneyType = ledgerType === '押金收款核销' || ledgerType === '押金退还核销' || ledgerType === '付款申请' || ledgerType === '付款核销';
    if (isMoneyType && amountNum <= 0) {
      onNotify('请填写大于 0 的流水金额', 'warning');
      return;
    }
    if (ledgerType === '押金退还核销' && amountNum > depositPendingRefund) {
      onNotify(`退还金额不能超过待退押金 ¥${depositPendingRefund.toLocaleString()}`, 'warning');
      return;
    }
    if ((ledgerType === '入库单' || ledgerType === '出库单') && snList.length === 0) {
      onNotify('入库/出库流水请填写至少一个设备 SN 码', 'warning');
      return;
    }
    const ok = await runAction(
      'ledger',
      () =>
        createProjectLoanLedger(loan.id, {
          ledgerType,
          refNo: ledgerRefNo.trim() || undefined,
          amount: amountNum,
          snCodes: snList,
          operatorName,
          note: ledgerNote.trim(),
        }),
      `${ledgerType}已登记`
    );
    if (ok) {
      setLedgerOpen(false);
      setLedgerRefNo('');
      setLedgerAmount('');
      setLedgerSn('');
      setLedgerNote('');
    }
  };

  const handleDispatchTestWorkorder = async () => {
    if (busy) return;
    if (!approved) return onNotify('请先完成借测审批', 'warning');
    setBusy('wo');
    try {
      const created = await createTestWorkorder({
        loanId: loan.id,
        loanNo: loan.loanNo,
        projectName: loan.projectName,
        channelName: loan.channelName,
        customerName: loan.customerName,
        vendorBrand: loan.vendorBrand,
        productLine: loan.items[0]?.productLine || loan.vendorBrand,
        pmName: loan.aftersalesOwner || '赵建国',
        techOwner: loan.aftersalesOwner || '何志伟',
        salesOwner: loan.ownerName,
        presalesOwner: loan.presalesName,
        planStartDate: getTodayStr(),
        planEndDate: loan.expectedReturnDate,
        plannedManDays: 3,
      });
      setLinkedWorkorders((prev) => [created, ...prev]);
      onUpdated({ ...loan, testStatus: '测试中' });
      onNotify(`已派发技术测试工单 ${created.code}`, 'success');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : '派发测试工单失败', 'error');
    } finally {
      setBusy(null);
    }
  };

  const openLedgerPreset = (preset: ProjectLoanLedgerType) => {
    if (!approved) return onNotify('请先完成借测审批', 'warning');
    setLedgerType(preset);
    if (preset === '押金收款核销') setLedgerAmount(String(Math.max(0, loan.depositRequired - loan.depositReceived)));
    else if (preset === '押金退还核销') setLedgerAmount(String(depositPendingRefund));
    else setLedgerAmount('');
    setLedgerSn(loan.items.map((i) => i.snCode).filter((s) => s && s !== '待原厂分配' && s !== '待分配').join(', '));
    setLedgerOpen(true);
    requestAnimationFrame(() => {
      ledgerSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  return (
    <Drawer
      open={Boolean(loan)}
      onClose={onClose}
      title={loan.projectName}
      subtitle={`${loan.loanNo} · ${loan.loanType} · ${loan.region}`}
      badge={
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge value={loan.stage} />
          <StatusBadge value={loan.testStatus} />
          <StatusBadge value={loan.approvalStatus} />
          {loan.overdueDays > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200 tabular-nums">
              <AlertTriangle className="h-3 w-3" />
              超期 {loan.overdueDays} 天
            </span>
          )}
        </div>
      }
      widthClass="max-w-4xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-slate-500">
            <span>商务：{loan.commerceOwner}</span>
            <span>·</span>
            <span>售后：{loan.aftersalesOwner}</span>
            <span>·</span>
            <span>财务：{loan.financeOwner}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!isClosedLoan && approved && (
              <button type="button" onClick={() => void handleDispatchTestWorkorder()} disabled={Boolean(busy)} className="oa-btn-subtle h-8 whitespace-nowrap text-xs disabled:opacity-55">
                <FlaskConical className="h-3.5 w-3.5 text-[#2356D8]" />
                {busy === 'wo' ? '派发中...' : '派发测试工单'}
              </button>
            )}
            {approved && nextStageLabel && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void runAction('stage', () => advanceProjectLoanStage(loan.id, { nextStage: nextStageLabel, note: stageNote.trim() || undefined, operatorName }), (u) => `已推进至「${u.stage}」`)}
                className="oa-btn-brand h-8 whitespace-nowrap text-xs disabled:opacity-55"
              >
                <span>{busy === 'stage' ? '推进中...' : `推进至「${nextStageLabel}」`}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(busy) || loan.sealed || isClosedLoan || !approved}
            title={!approved ? '请先完成借测审批' : undefined}
            onClick={() => void runAction('seal', () => sealProjectLoan(loan.id), '电子盖章已完成')}
            className="oa-btn-seal min-h-9 whitespace-nowrap px-2.5 text-xs disabled:opacity-55"
          >
            <Stamp className="h-3.5 w-3.5" />
            {busy === 'seal' ? '盖章中...' : loan.sealed ? '已盖章' : '电子盖章'}
          </button>
          {!isClosedLoan && approved && (
            <button type="button" disabled={Boolean(busy)} onClick={() => void runAction('urge', () => urgeProjectLoan(loan.id), '已发送归还催办提醒')} className="oa-btn-urge min-h-9 whitespace-nowrap px-2.5 text-xs disabled:opacity-55">
              <Bell className="h-3.5 w-3.5" />
              {busy === 'urge' ? '催办中...' : '催办'}
            </button>
          )}
          {(loan.approvalStatus === '草稿' || loan.approvalStatus === '已驳回') && !isClosedLoan && (
            <button type="button" disabled={Boolean(busy)} onClick={() => void runAction('approval', () => submitProjectLoanApproval(loan.id), '已提交借测审批')} className="oa-btn-approve min-h-9 whitespace-nowrap px-2.5 text-xs disabled:opacity-55">
              <Send className="h-3.5 w-3.5" />
              {busy === 'approval' ? '提交中...' : loan.approvalStatus === '已驳回' ? '重新提交' : '提交审批'}
            </button>
          )}
          {loan.approvalStatus === '审批中' && canApprove && (
            <>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void runAction('approve', () => reviewProjectLoanApproval(loan.id, 'APPROVED', undefined, operatorName), (updated) => updated.approvalStatus === '已通过' ? '借测审批已通过' : '已同意，等待后续审批')}
                className="oa-btn-approve min-h-9 whitespace-nowrap px-2.5 text-xs disabled:opacity-55"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {busy === 'approve' ? '审批中...' : '审批通过'}
              </button>
              <button
                type="button"
                disabled={Boolean(busy)}
                aria-expanded={rejectOpen}
                onClick={() => setRejectOpen((v) => !v)}
                className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-[#DC2626] transition hover:bg-rose-100 disabled:opacity-55"
              >
                <XCircle className="h-3.5 w-3.5" />
                驳回
              </button>
            </>
          )}
          {!isClosedLoan && approved && (
            <button type="button" disabled={Boolean(busy)} onClick={() => openLedgerPreset(depositPendingRefund > 0 && loan.stage === '退还阶段' ? '押金退还核销' : '押金收款核销')} className="oa-btn-brand min-h-9 whitespace-nowrap px-2.5 text-xs disabled:opacity-55">
              <Plus className="h-3.5 w-3.5" />
              登记流水
            </button>
          )}
        </div>
        {rejectOpen && loan.approvalStatus === '审批中' && (
          <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3">
            <div className="mb-1.5 font-semibold text-[#DC2626]">驳回借测审批</div>
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label="驳回说明"
                value={rejectComment}
                onChange={(e) => setRejectComment(e.target.value)}
                placeholder="填写驳回说明（如押金比例、设备清单或归还周期需调整）"
                className="oa-input min-w-0 basis-full sm:basis-[220px] flex-1 bg-white"
              />
              <button type="button" onClick={() => setRejectOpen(false)} className="oa-btn-ghost h-8 text-xs">取消</button>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={async () => {
                  const ok = await runAction('reject', () => reviewProjectLoanApproval(loan.id, 'REJECTED', rejectComment.trim() || '请核对押金及归还周期后重提', operatorName), '已驳回该借测单');
                  if (!ok) return;
                  setRejectOpen(false);
                  setRejectComment('');
                }}
                className="inline-flex h-8 items-center rounded-lg bg-[#DC2626] px-3 text-xs font-semibold text-white transition hover:bg-rose-700"
              >
                确认驳回
              </button>
            </div>
          </div>
        )}

        <DrawerSection title="借测摘要与押金台账" icon={<Wallet className="h-3.5 w-3.5" />} tone="brand">
          {(loan.sealedAt || loan.urgedAt) && (
            <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-[#EDF2F7] pb-2.5 text-[11px] tabular-nums">
              {loan.sealedAt && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-[#0F8A5F] ring-1 ring-inset ring-emerald-200">
                  <Stamp className="h-3 w-3" />
                  已盖章 · {loan.sealedAt}
                </span>
              )}
              {loan.urgedAt && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-medium text-[#B45309] ring-1 ring-inset ring-amber-200">
                  <Bell className="h-3 w-3" />
                  最近催办 · {loan.urgedAt}
                </span>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <div className="text-[11px] text-slate-400">关联渠道</div>
              <div className="mt-0.5 font-semibold text-slate-900">{loan.channelName}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">最终客户</div>
              <div className="mt-0.5 font-semibold text-slate-900">{loan.customerName}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">原厂品牌</div>
              <div className="mt-1"><VendorLogo brand={loan.vendorBrand} size="xs" variant="pill" /></div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">借出 / 预计归还</div>
              <div className="mt-0.5 font-medium tabular-nums text-slate-800">
                {loan.loanDate} / <span className={loan.overdueDays > 0 ? 'font-bold text-[#DC2626]' : ''}>{loan.expectedReturnDate}</span>
              </div>
              {loan.actualReturnDate && <div className="text-[11px] text-[#0F8A5F] tabular-nums">实际归还：{loan.actualReturnDate}</div>}
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] pt-3 tabular-nums">
            <div className="pr-3">
              <div className="text-[11px] text-slate-400">应收押金</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900">¥{loan.depositRequired.toLocaleString()}</div>
            </div>
            <div className="px-3">
              <div className="text-[11px] text-slate-400">已收押金</div>
              <div className="mt-0.5 text-sm font-bold text-[#2356D8]">¥{loan.depositReceived.toLocaleString()}</div>
            </div>
            <div className="pl-3">
              <div className="text-[11px] text-slate-400">已退 / 待退押金</div>
              <div className="mt-0.5 text-sm font-bold text-[#0F8A5F]">
                ¥{loan.depositRefunded.toLocaleString()} <span className="text-xs font-medium text-slate-400">/ 待退 ¥{depositPendingRefund.toLocaleString()}</span>
              </div>
            </div>
          </div>
        </DrawerSection>

        {ledgerOpen && (
          <div ref={ledgerSectionRef}>
            <DrawerSection
              title="登记流水"
              icon={<FileCheck2 className="h-3.5 w-3.5" />}
              tone="emerald"
              extra={<button type="button" onClick={() => setLedgerOpen(false)} className="min-h-8 px-2 text-slate-600 hover:text-slate-700">收起</button>}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">流水类型</label>
                  <select aria-label="流水类型" value={ledgerType} onChange={(e) => setLedgerType(e.target.value as ProjectLoanLedgerType)} className="oa-input">
                    {LEDGER_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">单据编号（选填）</label>
                  <input aria-label="关联单号" value={ledgerRefNo} onChange={(e) => setLedgerRefNo(e.target.value)} placeholder="留空自动生成" className="oa-input font-mono" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">金额（元）</label>
                  <input aria-label="流水金额（元）" type="number" min={0} value={ledgerAmount} onChange={(e) => setLedgerAmount(e.target.value)} placeholder="0" className="oa-input tabular-nums" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">关联设备 SN 码</label>
                  <input aria-label="设备 SN 码" value={ledgerSn} onChange={(e) => setLedgerSn(e.target.value)} placeholder="入/出库必填，多个 SN 用逗号分隔" className="oa-input font-mono" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">说明备注</label>
                  <input aria-label="流水备注" value={ledgerNote} onChange={(e) => setLedgerNote(e.target.value)} placeholder="核销凭证或物流信息" className="oa-input" />
                </div>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => setLedgerOpen(false)} className="oa-btn-ghost h-8 text-xs">取消</button>
                <button type="button" disabled={busy === 'ledger'} onClick={() => void handleSaveLedger()} className="oa-btn-brand h-8 text-xs">
                  {busy === 'ledger' ? '登记中...' : '保存流水'}
                </button>
              </div>
            </DrawerSection>
          </div>
        )}

        <DrawerSection
          title="借测进度"
          icon={<ClipboardCheck className="h-3.5 w-3.5" />}
          tone="indigo"
          extra={
            nextStageLabel ? (
              <input aria-label="阶段推进备注"
                value={stageNote}
                onChange={(e) => setStageNote(e.target.value)}
                placeholder={`推进至「${nextStageLabel}」备注（选填）`}
                className="h-7 w-52 rounded-lg border border-[#DCE4F0] bg-white px-2.5 text-[11px] outline-none focus:border-[#2356D8]"
              />
            ) : (
              <StatusBadge value="已完成" />
            )
          }
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {LOAN_COLLAB_STAGES.map((def, idx) => {
              const card = loan.stageCards[def.key];
              const isDone = card?.status === 'done';
              const isActive = card?.status === 'active';
              return (
                <div
                  key={def.key}
                  className={`rounded-lg border px-3 py-2.5 transition ${
                    isActive
                      ? 'border-[#2356D8] bg-[#EEF3FF]/60'
                      : isDone
                      ? 'border-emerald-200 bg-emerald-50/40'
                      : 'border-[#EDF2F7] bg-[#FAFBFD]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-slate-900">{idx + 1}. {def.key}</span>
                    {isDone ? <CheckCircle2 className="h-3.5 w-3.5 text-[#0F8A5F]" /> : isActive ? <Clock className="h-3.5 w-3.5 text-[#2356D8]" /> : <span className="h-2 w-2 rounded-full bg-slate-300" />}
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-[#1D46B8]">{def.roles}</div>
                  <div className="mt-1 leading-relaxed text-[11px] text-slate-500">{def.summary}</div>
                  {card?.owners && <div className="mt-1.5 border-t border-[#EDF2F7] pt-1 text-[10.5px] text-slate-500">{card.owners}</div>}
                  {card?.note && <div className="mt-1 text-[10.5px] leading-snug text-slate-700">备注：{card.note}</div>}
                  {card?.updatedAt && <div className="mt-0.5 text-[10.5px] text-[#0F8A5F] tabular-nums">{card.updatedBy} · {card.updatedAt}</div>}
                </div>
              );
            })}
          </div>
        </DrawerSection>

        <ProjectLoanRelatedTabs
          loan={loan}
          linkedWorkorders={linkedWorkorders}
          busy={busy}
          onOpenLedgerPreset={openLedgerPreset}
          onDispatchWorkorder={() => void handleDispatchTestWorkorder()}
          onNavigateWorkorder={(wo) => {
            onClose();
            navigate(`/application/consign/projectTestOverview?q=${encodeURIComponent(wo.code)}`);
          }}
        />

        <DrawerSection title="审批记录" icon={<CheckCircle2 className="h-3.5 w-3.5" />} tone="emerald">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
            {loan.approvalTrail.map((node) => (
              <div key={node.step} className="border-l-2 border-[#CBD5E1] pl-3 sm:border-l-0 sm:border-t-2 sm:pl-0 sm:pt-2.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-slate-800">{node.step}. {node.role}</span>
                  <StatusBadge value={node.status} />
                </div>
                <div className="mt-1"><AvatarChip name={node.approver} showName size="sm" /></div>
                {node.time && <div className="mt-1 text-[10.5px] text-slate-400 tabular-nums">{node.time}</div>}
                {node.comment && <div className="mt-0.5 text-[11px] text-slate-500">{node.comment}</div>}
              </div>
            ))}
          </div>
        </DrawerSection>
      </div>
    </Drawer>
  );
};
