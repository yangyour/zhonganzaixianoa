import React, { useEffect, useMemo, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Download,
  FileCheck2,
  FileSearch,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { VendorLogo } from '@/components/common/VendorLogo';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  DEFAULT_VENDOR_BRANDS,
  MoneyInput,
  SegmentedSwitch,
  VendorSelect,
} from '@/components/ui/OverlayFormKit';
import { TenderRfpAiAnalyzerModal } from '@/components/crm/TenderRfpAiAnalyzerModal';
import {
  createBidDeposit,
  diffCalendarDays,
  exportProjectSow,
  getProjectBidding,
  listBidDeposits,
  refundBidDeposit,
  saveProjectBidding,
  type AuthLetterStatus,
  type BidDepositRecord,
  type BidDepositType,
  type ProjectBiddingInfo,
  type VendorAuthLetterItem,
} from '@/services/api/salesUpgrade.api';
import { getTodayStr } from '@/utils/date';
import type { EquipmentLineItem } from '@/types/oa';

export interface ProjectBiddingDepositCardProps {
  projectId: string;
  projectCode: string;
  projectName: string;
  customerName: string;
  brand: string;
  expectedAmount: number;
  items?: EquipmentLineItem[];
  onNotify?: (message: string, tone?: 'success' | 'warning' | 'info') => void;
}

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const AUTH_ORDER: AuthLetterStatus[] = ['未申请', '审批中', '已签发', '已驳回'];
const AUTH_STYLE: Record<AuthLetterStatus, string> = {
  未申请: 'bg-slate-100 text-slate-600 hover:bg-slate-200/80',
  审批中: 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200 hover:bg-amber-100/70',
  已签发: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200 hover:bg-emerald-100/70',
  已驳回: 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200 hover:bg-rose-100/70',
};

export const ProjectBiddingDepositCard: React.FC<ProjectBiddingDepositCardProps> = ({
  projectId,
  projectCode,
  projectName,
  customerName,
  brand,
  expectedAmount,
  items,
  onNotify,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [bidding, setBidding] = useState<ProjectBiddingInfo | null>(null);
  const [biddingDirty, setBiddingDirty] = useState(false);
  const [deposits, setDeposits] = useState<BidDepositRecord[]>([]);
  const [savingBid, setSavingBid] = useState(false);
  const [exportingSow, setExportingSow] = useState(false);
  const [rfpOpen, setRfpOpen] = useState(false);
  const [newAuthBrand, setNewAuthBrand] = useState(brand || '深信服');
  const [newAuthType, setNewAuthType] = useState<VendorAuthLetterItem['authType']>('唯一授权函');
  const [addingDeposit, setAddingDeposit] = useState(false);
  const [submittingDeposit, setSubmittingDeposit] = useState(false);
  const [depositError, setDepositError] = useState('');
  const [depositDraft, setDepositDraft] = useState({
    depositType: '现金保证金' as BidDepositType,
    payeeAgency: '',
    amount: '',
    paidDate: getTodayStr(),
    expectedRefundDate: '',
  });
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [refundAmountDraft, setRefundAmountDraft] = useState('');
  const [submittingRefund, setSubmittingRefund] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadFailed(false);
    setBiddingDirty(false);
    void Promise.all([
      getProjectBidding(projectId, brand, controller.signal),
      listBidDeposits(projectId, controller.signal),
    ])
      .then(([bidRes, depRes]) => {
        if (controller.signal.aborted) return;
        setBidding(bidRes);
        setDeposits(depRes);
        setDepositDraft((p) => ({ ...p, payeeAgency: p.payeeAgency || bidRes.agencyName || '' }));
      })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true); })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [projectId, brand, retry]);

  const bidOpenDays = useMemo(
    () => (bidding?.bidOpenAt ? diffCalendarDays(bidding.bidOpenAt) : null),
    [bidding?.bidOpenAt]
  );
  const overdueDeposits = useMemo(
    () =>
      deposits.filter(
        (d) =>
          d.status !== '已全额退还' &&
          d.status !== '已转履约' &&
          (diffCalendarDays(d.expectedRefundDate) ?? 0) < 0
      ),
    [deposits]
  );
  const totalUnrefunded = useMemo(
    () =>
      deposits.reduce((sum, d) => {
        if (d.status === '已全额退还' || d.status === '已转履约') return sum;
        return sum + Math.max(0, d.amount - d.refundedAmount);
      }, 0),
    [deposits]
  );
  const issuedAuthCount = (bidding?.authLetters || []).filter((a) => a.status === '已签发').length;
  const totalAuthCount = (bidding?.authLetters || []).length;

  const updateBidding = (updater: (prev: ProjectBiddingInfo) => ProjectBiddingInfo) => {
    setBidding((prev) => (prev ? updater(prev) : prev));
    setBiddingDirty(true);
  };

  const reloadBiddingAfterSync = async () => {
    const bidRes = await getProjectBidding(projectId, brand);
    setBidding(bidRes);
    setBiddingDirty(false);
  };

  const handleExportSow = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (exportingSow) return;
    setExportingSow(true);
    try {
      await exportProjectSow(projectId, {
        code: projectCode,
        name: projectName,
        customerName,
        brand,
        expectedAmount,
        items,
      });
      onNotify?.('工作说明书 SOW 已导出', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'SOW 导出失败', 'warning');
    } finally {
      setExportingSow(false);
    }
  };

  const handleSaveBidding = async () => {
    if (!bidding || savingBid) return;
    setSavingBid(true);
    try {
      const saved = await saveProjectBidding(projectId, {
        tenderNo: bidding.tenderNo,
        agencyName: bidding.agencyName,
        signupDeadline: bidding.signupDeadline,
        bidOpenAt: bidding.bidOpenAt,
        authLetters: bidding.authLetters,
      });
      setBidding(saved);
      setBiddingDirty(false);
      onNotify?.('招投标与授权函信息已保存', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '保存失败', 'warning');
    } finally {
      setSavingBid(false);
    }
  };

  const cycleAuthStatus = (letterId: string) => {
    updateBidding((prev) => ({
      ...prev,
      authLetters: prev.authLetters.map((item) =>
        item.id !== letterId
          ? item
          : {
              ...item,
              status: AUTH_ORDER[(AUTH_ORDER.indexOf(item.status) + 1) % AUTH_ORDER.length],
            }
      ),
    }));
  };

  const handleAddAuthLetter = () => {
    if (!bidding || !newAuthBrand.trim()) return;
    updateBidding((prev) => ({
      ...prev,
      authLetters: [
        ...prev.authLetters,
        {
          id: `auth-${Date.now()}`,
          brand: newAuthBrand.trim(),
          authType: newAuthType,
          status: '未申请',
        },
      ],
    }));
  };

  const handleCreateDeposit = async () => {
    if (submittingDeposit) return;
    const amount = Number(depositDraft.amount);
    if (!depositDraft.payeeAgency.trim()) {
      setDepositError('请填写收款机构');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setDepositError('请输入大于 0 的保证金金额');
      return;
    }
    setDepositError('');
    setSubmittingDeposit(true);
    try {
      const created = await createBidDeposit({
        projectId,
        depositType: depositDraft.depositType,
        payeeAgency: depositDraft.payeeAgency.trim(),
        amount,
        paidDate: depositDraft.paidDate || getTodayStr(),
        expectedRefundDate: depositDraft.expectedRefundDate || getTodayStr(),
      });
      setDeposits((prev) => [created, ...prev]);
      setAddingDeposit(false);
      setDepositDraft((prev) => ({ ...prev, amount: '' }));
      onNotify?.('保证金记录已登记', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '登记失败', 'warning');
    } finally {
      setSubmittingDeposit(false);
    }
  };

  const handleConfirmRefund = async (dep: BidDepositRecord) => {
    if (submittingRefund) return;
    const amt = Number(refundAmountDraft);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify?.('请输入有效退还金额', 'warning');
      return;
    }
    setSubmittingRefund(true);
    try {
      const updated = await refundBidDeposit(dep.id, { projectId, refundedAmount: amt });
      setDeposits((prev) => prev.map((d) => (d.id === dep.id ? updated : d)));
      setRefundingId(null);
      setRefundAmountDraft('');
      onNotify?.('保证金退还已核销', 'success');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '核销失败', 'warning');
    } finally {
      setSubmittingRefund(false);
    }
  };

  return (
    <div className="overflow-hidden border-t border-[#EDF2F7] tabular-nums">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        onKeyDown={(e) => {
          if (e.currentTarget !== e.target) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setExpanded((v) => !v);
          }
        }}
        className="flex min-h-[44px] cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-2.5 transition hover:bg-[#F8FAFC] focus-visible:bg-[#EEF3FF]/40 focus-visible:outline-none"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="h-3.5 w-1 shrink-0 rounded-full bg-[#2356D8]" />
          <span className="text-[13px] font-bold text-slate-900">招投标与保证金</span>
          {bidOpenDays !== null && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                bidOpenDays < 0
                  ? 'bg-slate-100 text-slate-500'
                  : bidOpenDays <= 5
                  ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                  : 'bg-[#EEF3FF] text-[#1D46B8]'
              }`}
            >
              <CalendarClock className="h-3 w-3" />
              {bidOpenDays < 0 ? `已开标 ${Math.abs(bidOpenDays)} 天` : `距开标 ${bidOpenDays} 天`}
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-600">
            <ShieldCheck className="h-3 w-3 text-[#0F8A5F]" />
            授权函 {issuedAuthCount}/{totalAuthCount}
          </span>
          {totalUnrefunded > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F6FA] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-600">
              待退 ¥{totalUnrefunded.toLocaleString('zh-CN')}
            </span>
          )}
          {overdueDeposits.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-rose-200">
              <AlertTriangle className="h-3 w-3" />
              {overdueDeposits.length} 笔超期未退
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setRfpOpen(true);
            }}
            className="oa-btn-ghost h-7 px-2.5 text-[11px] active:scale-[0.98]"
          >
            <FileSearch className="h-3 w-3 text-[#2356D8]" />
            标书排雷与应标表
          </button>
          <button
            type="button"
            disabled={exportingSow}
            onClick={(e) => void handleExportSow(e)}
            className="oa-btn-ghost h-7 px-2.5 text-[11px] active:scale-[0.98]"
          >
            {exportingSow ? (
              <Loader2 className="h-3 w-3 animate-spin text-[#2356D8]" />
            ) : (
              <Download className="h-3 w-3 text-[#2356D8]" />
            )}
            {exportingSow ? '导出中...' : '导出 SOW'}
          </button>
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${
              expanded ? 'rotate-180 text-[#2356D8]' : ''
            }`}
          />
        </div>
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT }}
            className="overflow-hidden border-t border-[#EDF2F7]"
          >
            {loadFailed ? (
              <div role="alert" className="flex items-center justify-center gap-3 px-3 py-5 text-xs text-slate-700">
                招投标与保证金读取失败
                <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => setRetry((n) => n + 1)}>重新加载</button>
              </div>
            ) : loading && !bidding ? (
              <div className="space-y-3 p-4" aria-busy="true">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[0, 1, 2, 3].map((i) => (
                    <span key={i} className="oa-skeleton h-11 rounded-lg" />
                  ))}
                </div>
                <span className="oa-skeleton block h-16 w-full rounded-lg" />
              </div>
            ) : bidding ? (
              <div className="divide-y divide-[#EDF2F7] text-xs">
                <div className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-800">标书与开标节点</span>
                      {biddingDirty && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-[#B45309]">
                          未保存
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={savingBid}
                      onClick={() => void handleSaveBidding()}
                      className="oa-btn-brand h-7 px-2.5 text-[11px] active:scale-[0.98]"
                    >
                      {savingBid ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Save className="h-3 w-3" />
                      )}
                      {savingBid ? '保存中...' : '保存'}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-slate-500">招标编号</span>
                      <input
                        aria-label="招标编号"
                        value={bidding.tenderNo}
                        onChange={(e) => updateBidding((p) => ({ ...p, tenderNo: e.target.value }))}
                        placeholder="输入招标编号"
                        className="oa-input h-8 font-mono text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-slate-500">招标代理机构</span>
                      <input
                        aria-label="招标代理机构"
                        value={bidding.agencyName}
                        onChange={(e) => updateBidding((p) => ({ ...p, agencyName: e.target.value }))}
                        placeholder="输入招标代理机构"
                        className="oa-input h-8 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-slate-500">报名截止</span>
                      <input
                        type="date"
                        aria-label="报名截止日期"
                        value={bidding.signupDeadline.slice(0, 10)}
                        onChange={(e) =>
                          updateBidding((p) => ({ ...p, signupDeadline: e.target.value }))
                        }
                        className="oa-input h-8 text-xs tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[11px] text-slate-500">开标日期</span>
                      <input
                        type="date"
                        aria-label="开标日期"
                        value={bidding.bidOpenAt.slice(0, 10)}
                        onChange={(e) => updateBidding((p) => ({ ...p, bidOpenAt: e.target.value }))}
                        className="oa-input h-8 text-xs tabular-nums"
                      />
                    </label>
                  </div>
                </div>

                <div className="space-y-2.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      <FileCheck2 className="h-3.5 w-3.5 text-[#2356D8]" />
                      原厂授权函追踪
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <div className="w-[116px]">
                        <VendorSelect
                          ariaLabel="授权函原厂品牌"
                          size="small"
                          value={newAuthBrand}
                          brands={DEFAULT_VENDOR_BRANDS}
                          onChange={setNewAuthBrand}
                        />
                      </div>
                      <Select
                        aria-label="授权函类型"
                        size="small"
                        popupMatchSelectWidth={false}
                        value={newAuthType}
                        onChange={(val) => setNewAuthType(val as VendorAuthLetterItem['authType'])}
                        className="oa-antd-select-xs w-[134px]"
                        styles={{ popup: { root: { minWidth: 156 } } }}
                        options={[
                          { value: '唯一授权函', label: '唯一授权函' },
                          { value: '原厂服务承诺函', label: '原厂服务承诺函' },
                          { value: '原厂参数确认函', label: '原厂参数确认函' },
                        ]}
                      />
                      <button
                        type="button"
                        onClick={handleAddAuthLetter}
                        className="oa-btn-subtle h-[30px] px-2.5 text-[11px] active:scale-[0.98]"
                      >
                        <Plus className="h-3 w-3" />
                        添加
                      </button>
                    </div>
                  </div>
                  {bidding.authLetters.length === 0 ? (
                    <div className="py-3 text-center text-slate-400">暂无原厂授权函记录</div>
                  ) : (
                    <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                      {bidding.authLetters.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <VendorLogo brand={item.brand} size="xs" showName />
                            <span className="font-medium text-slate-700">{item.authType}</span>
                            {item.authNo && (
                              <span className="truncate font-mono text-[10.5px] text-slate-400">
                                {item.authNo}
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {item.validUntil && (
                              <span className="text-[11px] tabular-nums text-slate-400">
                                有效至 {item.validUntil}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => cycleAuthStatus(item.id)}
                              title="点击切换签发状态"
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${AUTH_STYLE[item.status]}`}
                            >
                              {item.status}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                      <Wallet className="h-3.5 w-3.5 text-[#2356D8]" />
                      投标保证金与保函退还（{deposits.length}）
                    </span>
                    <button
                      type="button"
                      aria-expanded={addingDeposit} disabled={submittingDeposit}
                      onClick={() => {
                        setAddingDeposit((v) => !v);
                        setDepositError('');
                      }}
                      className="oa-btn-ghost h-7 px-2.5 text-[11px] active:scale-[0.98]"
                    >
                      {addingDeposit ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      {addingDeposit ? '取消登记' : '登记保证金'}
                    </button>
                  </div>

                  <AnimatePresence initial={false}>
                    {addingDeposit && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18, ease: EASE_OUT }}
                        className="overflow-hidden"
                      >
                        <div className="space-y-2.5 border-y border-[#EDF2F7] bg-[#F7F9FC] p-3.5">
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-12">
                            <div className="sm:col-span-2 lg:col-span-4">
                              <span className="mb-1 block text-[10.5px] font-medium text-slate-500">缴纳方式</span>
                              <SegmentedSwitch
                                ariaLabel="缴纳方式"
                                size="sm"
                                value={depositDraft.depositType}
                                onChange={(val) =>
                                  setDepositDraft((p) => ({
                                    ...p,
                                    depositType: val as BidDepositType,
                                  }))
                                }
                                options={[
                                  { value: '现金保证金', label: '现金保证金' },
                                  { value: '银行保函', label: '银行保函' },
                                  { value: '保险保函', label: '保险保函' },
                                ]}
                              />
                            </div>
                            <label className="block lg:col-span-3">
                              <span className="mb-1 block text-[10.5px] font-medium text-slate-500">收款机构 *</span>
                              <input
                                aria-label="收款代理机构"
                                value={depositDraft.payeeAgency}
                                onChange={(e) => {
                                  setDepositDraft((p) => ({ ...p, payeeAgency: e.target.value }));
                                  if (depositError) setDepositError('');
                                }}
                                placeholder="收款代理机构"
                                className="oa-input h-8 py-0 text-xs"
                              />
                            </label>
                            <div className="lg:col-span-2">
                              <span className="mb-1 block text-[10.5px] font-medium text-slate-500">金额 *</span>
                              <MoneyInput
                                ariaLabel="保证金金额"
                                className="!h-8"
                                value={depositDraft.amount}
                                onChange={(raw) => {
                                  setDepositDraft((p) => ({ ...p, amount: raw }));
                                  if (depositError) setDepositError('');
                                }}
                                placeholder="0.00"
                              />
                            </div>
                            <label className="block lg:col-span-2">
                              <span className="mb-1 block text-[10.5px] font-medium text-slate-500">应退日期</span>
                              <input
                                type="date"
                                aria-label="应退日期"
                                value={depositDraft.expectedRefundDate}
                                onChange={(e) =>
                                  setDepositDraft((p) => ({
                                    ...p,
                                    expectedRefundDate: e.target.value,
                                  }))
                                }
                                className="oa-input h-8 py-0 text-xs tabular-nums"
                              />
                            </label>
                            <div className="flex items-end lg:col-span-1">
                              <button
                                type="button"
                                disabled={submittingDeposit}
                                onClick={() => void handleCreateDeposit()}
                                className="oa-btn-brand h-8 w-full justify-center px-2 text-xs active:scale-[0.98]"
                              >
                                {submittingDeposit ? '提交' : '登记'}
                              </button>
                            </div>
                          </div>
                          {depositError && (
                            <div className="text-[11px] font-medium text-[#DC2626]" role="alert">
                              {depositError}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {deposits.length === 0 ? (
                    <div className="py-3 text-center text-slate-400">暂无投标保证金或保函记录</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="oa-table min-w-[560px] w-full text-[11.5px]">
                        <thead>
                          <tr>
                            <th className="px-2 py-1.5">方式 / 收款机构</th>
                            <th className="px-2 py-1.5 text-right">缴纳金额</th>
                            <th className="px-2 py-1.5">应退日期</th>
                            <th className="px-2 py-1.5 text-right">分次退款进度</th>
                            <th className="px-2 py-1.5 text-right">状态 / 操作</th>
                          </tr>
                        </thead>
                        <tbody>
                          {deposits.map((dep) => {
                            const remainDays = diffCalendarDays(dep.expectedRefundDate);
                            const isSettled =
                              dep.status === '已全额退还' || dep.status === '已转履约';
                            const isOverdue = !isSettled && remainDays !== null && remainDays < 0;
                            const unrefunded = Math.max(0, dep.amount - dep.refundedAmount);
                            const refundPct =
                              dep.amount > 0
                                ? Math.min(100, Math.round((dep.refundedAmount / dep.amount) * 100))
                                : 0;

                            return (
                              <tr
                                key={dep.id}
                                className={`oa-row ${isOverdue ? 'bg-rose-50/40' : ''}`}
                              >
                                <td className="px-2 py-2">
                                  <div className="font-semibold text-slate-900">
                                    {dep.payeeAgency}
                                  </div>
                                  <div className="text-[10.5px] tabular-nums text-slate-500">
                                    {dep.depositType} · 缴纳 {dep.paidDate}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-2 py-2 text-right font-semibold tabular-nums text-slate-900">
                                  ¥{dep.amount.toLocaleString('zh-CN')}
                                </td>
                                <td className="whitespace-nowrap px-2 py-2 tabular-nums">
                                  <span
                                    className={
                                      isOverdue ? 'font-semibold text-[#DC2626]' : 'text-slate-600'
                                    }
                                  >
                                    {dep.expectedRefundDate}
                                  </span>
                                  {isOverdue && remainDays !== null && (
                                    <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626]">
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      超期 {Math.abs(remainDays)} 天
                                    </span>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">
                                  <div className="flex items-center justify-end gap-1.5">
                                    <span className="font-semibold text-[#0F8A5F]">
                                      ¥{dep.refundedAmount.toLocaleString('zh-CN')}
                                    </span>
                                    <span className="text-[10px] text-slate-400">
                                      ({refundPct}%)
                                    </span>
                                  </div>
                                  <div className="ml-auto mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-[#EDF2F7]">
                                    <div
                                      className={`h-full rounded-full transition-all duration-300 ${
                                        isSettled
                                          ? 'bg-[#0F8A5F]'
                                          : isOverdue
                                          ? 'bg-[#DC2626]'
                                          : refundPct > 0
                                          ? 'bg-[#2356D8]'
                                          : 'bg-slate-300'
                                      }`}
                                      style={{ width: `${refundPct}%` }}
                                    />
                                  </div>
                                  {!isSettled && unrefunded > 0 && (
                                    <div className="mt-0.5 text-[10px] text-slate-400">
                                      待退 ¥{unrefunded.toLocaleString('zh-CN')}
                                    </div>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-2 py-2 text-right">
                                  {refundingId === dep.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <input
                                        type="number"
                                        min={0}
                                        autoFocus
                                        aria-label="本次核销金额"
                                        value={refundAmountDraft}
                                        onChange={(e) => setRefundAmountDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.nativeEvent.isComposing || submittingRefund) return;
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            void handleConfirmRefund(dep);
                                          } else if (e.key === 'Escape') {
                                            e.preventDefault();
                                e.stopPropagation();
                                            setRefundingId(null);
                                            setRefundAmountDraft('');
                                          }
                                        }}
                                        placeholder={`待退 ${unrefunded}`}
                                        className="oa-input h-7 w-24 px-2 text-right text-[11px] tabular-nums"
                                      />
                                      <button
                                        type="button"
                                        disabled={submittingRefund}
                                        onClick={() => void handleConfirmRefund(dep)}
                                        className="oa-btn-brand h-7 px-2 text-[11px] active:scale-[0.98]"
                                      >
                                        <CheckCircle2 className="h-3 w-3" />
                                        {submittingRefund ? '核销中…' : '核销'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={submittingRefund}
                                        aria-label="取消核销"
                                        onClick={() => {
                                          setRefundingId(null);
                                          setRefundAmountDraft('');
                                        }}
                                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                                      >
                                        <X className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center gap-1.5">
                                      <StatusBadge value={dep.status} />
                                      {!isSettled && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setRefundingId(dep.id);
                                            setRefundAmountDraft(String(unrefunded));
                                          }}
                                          className="rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#2356D8] transition hover:bg-[#2356D8] hover:text-white active:scale-[0.98]"
                                        >
                                          退还核销
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      <TenderRfpAiAnalyzerModal
        open={rfpOpen}
        onClose={() => setRfpOpen(false)}
        projectId={projectId}
        projectName={projectName}
        brand={brand}
        onBiddingSynced={() => void reloadBiddingAfterSync()}
        onNotify={onNotify}
      />
    </div>
  );
};
