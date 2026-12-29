import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Dropdown, Input, InputNumber, Select } from 'antd';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Download,
  Equal,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Lock,
  Plus,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Trash2,
  UploadCloud,
  Wallet,
  X,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  EmptyState,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { API_MODE } from '@/services/http';
import { generateIdempotencyKey, createInvoice, listPurchaseOrders, listSalesContracts } from '@/services/api/commerce.api';
import {
  allocateBankReceipt,
  appendLocalInvoiceLedger,
  createBankReceipts,
  downloadDunningPdf,
  exportErpVouchers,
  generateCommissions,
  getArAging,
  listAllocatableContracts,
  listBankReceipts,
  listCommissions,
  listInvoiceLedger,
  parseEinvoiceFile,
  syncCommissionToPayroll,
  type AllocatableContractOption,
  type ArAgingItem,
  type ArAgingResponse,
  type BankReceiptRecord,
  type CommissionStatementItem,
  type CreateBankReceiptInput,
  type InvoiceLedgerItem,
  type ParsedEinvoiceResult,
} from '@/services/api/financeWorkspace.api';
import { getCurrentYearMonth, getTodayStr } from '@/utils/date';

export type FinanceWorkspaceTab = 'bank-pool' | 'invoices' | 'ar-aging' | 'commissions';

interface FinanceWorkspacePageProps {
  defaultTab?: FinanceWorkspaceTab;
  onSwitchToContracts?: () => void;
  contractBoardLabel?: string;
}

interface AllocationDraftRow {
  uid: string;
  contractId: string;
  amount: number;
  remark: string;
}

const fmtMoney = (val: number) =>
  `¥${Number(val || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtWan = (val: number) => {
  const amount = Number(val || 0);
  return Math.abs(amount) < 10000 && amount !== 0
    ? `${amount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}元`
    : `${(amount / 10000).toFixed(2)}万`;
};

const RECEIPT_STATUS_LABEL: Record<BankReceiptRecord['status'], string> = {
  pending: '待认领',
  partial: '进行中',
  allocated: '已完成',
};

const TAB_TRANSITION = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -4 },
  transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const },
};

const MobileCardSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="divide-y divide-[#EDF2F7] md:hidden" aria-busy="true" aria-label="列表加载中">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="space-y-2.5 p-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex-1 space-y-1.5">
            <span className="oa-skeleton block h-4 w-3/5 rounded" />
            <span className="oa-skeleton block h-3 w-2/5 rounded" />
          </div>
          <span className="oa-skeleton h-5 w-14 shrink-0 rounded-full" />
        </div>
        <span className="oa-skeleton block h-9 w-full rounded-lg" />
        <div className="flex justify-end gap-2">
          <span className="oa-skeleton h-7 w-20 rounded-lg" />
        </div>
      </div>
    ))}
  </div>
);

type AgingBucketKey = 'all' | 'notDue' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90Plus';

export const FinanceWorkspacePage: React.FC<FinanceWorkspacePageProps> = ({
  defaultTab = 'bank-pool',
  onSwitchToContracts,
  contractBoardLabel = '合同看板',
}) => {
  const { user, pushToast } = useOAStore();
  const [activeTab, setActiveTab] = useState<FinanceWorkspaceTab>(defaultTab);
  const [month, setMonth] = useState(() => (API_MODE === 'remote' ? getCurrentYearMonth() : '2026-12'));
  const [keyword, setKeyword] = useState('');

  // 水单池状态
  const [receipts, setReceipts] = useState<BankReceiptRecord[]>([]);
  const [receiptStatusFilter, setReceiptStatusFilter] = useState<string>('all');
  const [loadFailure, setLoadFailure] = useState<FinanceWorkspaceTab | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const [receiptsLoading, setReceiptsLoading] = useState(true);
  const [contracts, setContracts] = useState<AllocatableContractOption[]>([]);

  // 发票台账状态
  const [invoices, setInvoices] = useState<InvoiceLedgerItem[]>([]);
  const [invoiceDirection, setInvoiceDirection] = useState<'all' | 'sales' | 'purchase'>('all');
  const [invoicesLoading, setInvoicesLoading] = useState(false);

  // 应收账龄状态
  const [arAging, setArAging] = useState<ArAgingResponse>({
    summary: { totalUnpaid: 0, notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90Plus: 0, overdueCount: 0 },
    items: [],
  });
  const [agingFilter, setAgingFilter] = useState<'all' | 'overdue' | 'high'>('all');
  const [agingBucketFilter, setAgingBucketFilter] = useState<AgingBucketKey>('all');
  const [agingLoading, setAgingLoading] = useState(false);
  const [downloadingDunningId, setDownloadingDunningId] = useState<string | null>(null);
  const [downloadedDunningId, setDownloadedDunningId] = useState<string | null>(null);

  // 提成核算状态
  const [commissions, setCommissions] = useState<CommissionStatementItem[]>([]);
  const [commissionsLoading, setCommissionsLoading] = useState(false);
  const [generatingCommission, setGeneratingCommission] = useState(false);
  const [syncingCommissionId, setSyncingCommissionId] = useState<string | null>(null);
  const [recentlySyncedId, setRecentlySyncedId] = useState<string | null>(null);
  const [drillCommission, setDrillCommission] = useState<CommissionStatementItem | null>(null);

  // 凭证导出菜单
  const [exportingErp, setExportingErp] = useState(false);

  // 登记/导入水单弹窗
  const [createReceiptOpen, setCreateReceiptOpen] = useState(false);
  const [createReceiptMode, setCreateReceiptMode] = useState<'single' | 'batch'>('single');
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [receiptForm, setReceiptForm] = useState<CreateBankReceiptInput>({
    bankFlowNo: '',
    payerName: '',
    bankAccountName: '招商银行深圳高新支行基本户',
    totalAmount: 0,
    tradeDate: getTodayStr(),
    summary: '',
  });
  const [batchRawText, setBatchRawText] = useState('');

  // 一拆多水单认领弹窗
  const [allocTarget, setAllocTarget] = useState<BankReceiptRecord | null>(null);
  const [allocRows, setAllocRows] = useState<AllocationDraftRow[]>([]);
  const [allocSubmitting, setAllocSubmitting] = useState(false);
  const allocationAttempt = useRef({ body: '', key: '' });

  // 水单核销历史抽屉
  const [historyReceipt, setHistoryReceipt] = useState<BankReceiptRecord | null>(null);

  // 数电发票识别弹窗
  const [einvoiceOpen, setEinvoiceOpen] = useState(false);
  const [einvoiceDragging, setEinvoiceDragging] = useState(false);
  const [einvoiceParsing, setEinvoiceParsing] = useState(false);
  const [einvoiceFileName, setEinvoiceFileName] = useState('');
  const [einvoiceDirection, setEinvoiceDirection] = useState<'sales' | 'purchase'>('sales');
  const [einvoiceContractNo, setEinvoiceContractNo] = useState('');
  const [parsedInvoice, setParsedInvoice] = useState<ParsedEinvoiceResult | null>(null);
  const einvoiceInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  const loadBankPool = useCallback(async (signal?: AbortSignal) => {
    setLoadFailure((v) => v === 'bank-pool' ? null : v);
    setReceiptsLoading(true);
    try {
      const [poolRes, contractList] = await Promise.all([
        listBankReceipts({}, signal),
        listAllocatableContracts(signal),
      ]);
      if (signal?.aborted) return;
      setReceipts(poolRes.data);
      setContracts(contractList);
    } catch (err) {
      if (!signal?.aborted) {
        setLoadFailure('bank-pool');
        pushToast(err instanceof Error ? err.message : '加载水单池失败', 'error');
      }
    } finally {
      if (!signal?.aborted) setReceiptsLoading(false);
    }
  }, [pushToast]);

  const loadInvoices = useCallback(async (signal?: AbortSignal) => {
    setLoadFailure((v) => v === 'invoices' ? null : v);
    setInvoicesLoading(true);
    try {
      const res = await listInvoiceLedger({ month, direction: invoiceDirection }, signal);
      if (!signal?.aborted) setInvoices(res.data);
    } catch (err) {
      if (!signal?.aborted) {
        setLoadFailure('invoices');
        pushToast(err instanceof Error ? err.message : '加载发票台账失败', 'error');
      }
    } finally {
      if (!signal?.aborted) setInvoicesLoading(false);
    }
  }, [invoiceDirection, month, pushToast]);

  const loadArAging = useCallback(async (signal?: AbortSignal) => {
    setLoadFailure((v) => v === 'ar-aging' ? null : v);
    setAgingLoading(true);
    try {
      const res = await getArAging(signal);
      if (!signal?.aborted) setArAging(res.data);
    } catch (err) {
      if (!signal?.aborted) {
        setLoadFailure('ar-aging');
        pushToast(err instanceof Error ? err.message : '加载应收账龄失败', 'error');
      }
    } finally {
      if (!signal?.aborted) setAgingLoading(false);
    }
  }, [pushToast]);

  const loadCommissions = useCallback(async (signal?: AbortSignal) => {
    setLoadFailure((v) => v === 'commissions' ? null : v);
    setCommissionsLoading(true);
    try {
      const res = await listCommissions(month, signal);
      if (!signal?.aborted) setCommissions(res.data);
    } catch (err) {
      if (!signal?.aborted) {
        setLoadFailure('commissions');
        pushToast(err instanceof Error ? err.message : '加载提成核算单失败', 'error');
      }
    } finally {
      if (!signal?.aborted) setCommissionsLoading(false);
    }
  }, [month, pushToast]);

  useEffect(() => {
    const controller = new AbortController();
    if (activeTab === 'bank-pool') void loadBankPool(controller.signal);
    if (activeTab === 'invoices') void loadInvoices(controller.signal);
    if (activeTab === 'ar-aging') void loadArAging(controller.signal);
    if (activeTab === 'commissions') void loadCommissions(controller.signal);
    return () => controller.abort();
  }, [activeTab, retrySeq, loadArAging, loadBankPool, loadCommissions, loadInvoices, user?.id]);

  // 过滤后数据
  const filteredReceipts = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return receipts.filter((r) => {
      if (receiptStatusFilter !== 'all' && r.status !== receiptStatusFilter) return false;
      if (
        kw &&
        !r.bankFlowNo.toLowerCase().includes(kw) &&
        !r.payerName.toLowerCase().includes(kw) &&
        !r.summary.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [keyword, receiptStatusFilter, receipts]);

  const filteredInvoices = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (invoiceDirection !== 'all' && inv.direction !== invoiceDirection) return false;
      if (
        kw &&
        !inv.invoiceNo.toLowerCase().includes(kw) &&
        !inv.counterpartyName.toLowerCase().includes(kw) &&
        !(inv.contractNo || '').toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [invoiceDirection, invoices, keyword]);

  const filteredAging = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return arAging.items.filter((item) => {
      if (agingFilter === 'overdue' && item.overdueDays <= 0) return false;
      if (agingFilter === 'high' && item.overdueDays <= 60) return false;
      if (agingBucketFilter !== 'all' && Number(item[agingBucketFilter] || 0) <= 0) return false;
      if (
        kw &&
        !item.contractNo.toLowerCase().includes(kw) &&
        !item.customerName.toLowerCase().includes(kw) &&
        !item.salesOwner.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [agingBucketFilter, agingFilter, arAging.items, keyword]);

  const filteredCommissions = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return commissions.filter((c) => {
      if (
        kw &&
        !c.employeeName.toLowerCase().includes(kw) &&
        !(c.deptName || '').toLowerCase().includes(kw) &&
        !c.roleTrack.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [commissions, keyword]);

  // 水单池统计
  const bankMetrics = useMemo(() => {
    const pendingCount = receipts.filter((r) => r.status !== 'allocated').length;
    const remainingTotal = receipts.reduce((s, r) => s + r.remainingAmount, 0);
    const totalInflow = receipts.reduce((s, r) => s + r.totalAmount, 0);
    const allocatedTotal = receipts.reduce((s, r) => s + r.allocatedAmount, 0);
    const rate = totalInflow > 0 ? Math.round((allocatedTotal / totalInflow) * 100) : 0;
    return { pendingCount, remainingTotal, totalInflow, rate };
  }, [receipts]);

  // 发票统计
  const invoiceMetrics = useMemo(() => {
    const salesTotal = invoices.filter((i) => i.direction === 'sales').reduce((s, i) => s + i.totalAmount, 0);
    const purchaseTotal = invoices.filter((i) => i.direction === 'purchase').reduce((s, i) => s + i.totalAmount, 0);
    const salesTax = invoices.filter((i) => i.direction === 'sales').reduce((s, i) => s + i.taxAmount, 0);
    const purchaseTax = invoices.filter((i) => i.direction === 'purchase').reduce((s, i) => s + i.taxAmount, 0);
    return { count: invoices.length, salesTotal, purchaseTotal, netTax: Math.max(0, salesTax - purchaseTax) };
  }, [invoices]);

  // 提成统计
  const commissionMetrics = useMemo(() => {
    const collected = commissions.reduce((s, c) => s + c.collectedAmount, 0);
    const profit = commissions.reduce((s, c) => s + c.realizedNetProfit, 0);
    const payout = commissions.reduce((s, c) => s + c.commissionAmount, 0);
    const synced = commissions.filter((c) => c.status === 'synced' || c.status === 'locked').length;
    return { collected, profit, payout, synced };
  }, [commissions]);

  // 批量粘贴水单解析
  const parsedBatchReceipts = useMemo<CreateBankReceiptInput[]>(() => {
    if (!batchRawText.trim()) return [];
    return batchRawText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const cols = line.split(/[\t,，]/).map((c) => c.trim());
        const amount = Number(String(cols[2] || '').replace(/[¥￥,]/g, ''));
        return {
          bankFlowNo: cols[0] || `IMP${Date.now().toString().slice(-6)}${idx}`,
          payerName: cols[1] || '',
          totalAmount: Number.isFinite(amount) ? amount : 0,
          tradeDate: /^\d{4}-\d{2}-\d{2}$/.test(cols[3] || '') ? cols[3] : getTodayStr(),
          bankAccountName: cols[4] || '招商银行深圳高新支行基本户',
          summary: cols[5] || '批量导入对公回款',
        };
      })
      .filter((r) => r.payerName && r.totalAmount > 0);
  }, [batchRawText]);

  const handleSaveReceipt = async () => {
    setSavingReceipt(true);
    try {
      if (createReceiptMode === 'single') {
        if (!receiptForm.payerName.trim() || Number(receiptForm.totalAmount) <= 0) {
          pushToast('请填写付款方户名和大于 0 的到账金额', 'warning');
          return;
        }
        await createBankReceipts(receiptForm);
        pushToast('公户水单已登记入池', 'success');
      } else {
        if (parsedBatchReceipts.length === 0) {
          pushToast('未识别到有效水单行，请按「流水号,付款方,金额,日期」格式粘贴', 'warning');
          return;
        }
        await createBankReceipts(parsedBatchReceipts);
        pushToast(`已批量导入 ${parsedBatchReceipts.length} 笔公户水单`, 'success');
      }
      setCreateReceiptOpen(false);
      setBatchRawText('');
      setReceiptForm({
        bankFlowNo: '',
        payerName: '',
        bankAccountName: '招商银行深圳高新支行基本户',
        totalAmount: 0,
        tradeDate: getTodayStr(),
        summary: '',
      });
      await loadBankPool();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '水单入池失败', 'error');
    } finally {
      setSavingReceipt(false);
    }
  };

  // 打开一拆多认领弹窗
  const openAllocateModal = (receipt: BankReceiptRecord) => {
    const matched = contracts.find((c) =>
      c.customerName.includes(receipt.payerName.slice(0, 4)) ||
      receipt.payerName.includes(c.customerName.slice(0, 4))
    );
    setAllocTarget(receipt);
    setAllocRows([
      {
        uid: `arow-${Date.now()}`,
        contractId: matched?.id || contracts[0]?.id || '',
        amount: receipt.remainingAmount,
        remark: receipt.summary || '',
      },
    ]);
  };

  const allocSum = useMemo(
    () => Number(allocRows.reduce((s, r) => s + Number(r.amount || 0), 0).toFixed(2)),
    [allocRows]
  );

  const allocExceeds = Boolean(allocTarget && allocSum > allocTarget.remainingAmount);
  const allocRemainingAfter = useMemo(
    () =>
      allocTarget
        ? Number((allocTarget.remainingAmount - allocSum).toFixed(2))
        : 0,
    [allocSum, allocTarget]
  );
  const allocPct = useMemo(() => {
    if (!allocTarget || allocTarget.remainingAmount <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((allocSum / allocTarget.remainingAmount) * 100)));
  }, [allocSum, allocTarget]);
  const allocHasDuplicate = useMemo(() => {
    const ids = allocRows.map((r) => r.contractId).filter(Boolean);
    return new Set(ids).size !== ids.length;
  }, [allocRows]);

  const handleEvenSplitAlloc = () => {
    if (!allocTarget || allocRows.length === 0) return;
    const totalCents = Math.round(allocTarget.remainingAmount * 100);
    const baseCents = Math.floor(totalCents / allocRows.length);
    const remainderCents = totalCents - baseCents * allocRows.length;
    setAllocRows((prev) =>
      prev.map((row, idx) => ({
        ...row,
        amount: (baseCents + (idx === prev.length - 1 ? remainderCents : 0)) / 100,
      }))
    );
  };

  const handleFillRowRemain = (uid: string) => {
    if (!allocTarget) return;
    const otherSum = allocRows
      .filter((r) => r.uid !== uid)
      .reduce((s, r) => s + Number(r.amount || 0), 0);
    const fillVal = Math.max(0, Number((allocTarget.remainingAmount - otherSum).toFixed(2)));
    setAllocRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, amount: fillVal } : r)));
  };

  const einvoiceTotalDelta = useMemo(() => {
    if (!parsedInvoice) return 0;
    const expected = Number((parsedInvoice.amountExclTax + parsedInvoice.taxAmount).toFixed(2));
    return Number((parsedInvoice.totalAmount - expected).toFixed(2));
  }, [parsedInvoice]);

  const handleConfirmAllocate = async () => {
    if (!allocTarget) return;
    if (allocExceeds) {
      pushToast('拆分合计金额不能超过水单剩余余额', 'warning');
      return;
    }
    if (allocHasDuplicate) {
      pushToast('存在重复选择的合同，请合并为同一行', 'warning');
      return;
    }
    const validLines = allocRows.filter((r) => r.contractId && Number(r.amount) > 0);
    if (!validLines.length || validLines.length !== allocRows.length) {
      pushToast('请逐行选择合同并填写核销金额', 'warning');
      return;
    }
    const allocations = validLines.map(row => ({
      contractId: row.contractId,
      amount: Number(row.amount),
      remark: row.remark.trim(),
    }));
    // 回执中断后重试同一份拆分单，沿用原提交编号。
    const body = JSON.stringify([allocTarget.id, allocations]);
    if (allocationAttempt.current.body !== body) {
      allocationAttempt.current = { body, key: generateIdempotencyKey('bank-alloc') };
    }
    setAllocSubmitting(true);
    try {
      await allocateBankReceipt(
        allocTarget.id,
        { allocations, idempotencyKey: allocationAttempt.current.key },
        contracts
      );
      allocationAttempt.current = { body: '', key: '' };
      pushToast(`水单 ${allocTarget.bankFlowNo} 已拆单核销 ${fmtMoney(allocSum)}`, 'success');
      setAllocTarget(null);
      await loadBankPool();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '核销提交失败', 'error');
    } finally {
      setAllocSubmitting(false);
    }
  };

  // 数电发票文件识别
  const handleEinvoiceFile = async (file: File) => {
    if (einvoiceParsing || postingInvoice) return;
    if (!/\.(pdf|xml)$/i.test(file.name)) {
      pushToast('仅支持上传数电发票 .pdf 或 .xml 文件', 'warning');
      return;
    }
    setParsedInvoice(null);
    setEinvoiceFileName(file.name);
    setEinvoiceParsing(true);
    try {
      const res = await parseEinvoiceFile(file);
      setParsedInvoice(res.data);
      setEinvoiceOpen(true);
      pushToast('已提取发票信息', 'success');
    } catch (err) {
      setEinvoiceFileName('');
      pushToast(err instanceof Error ? err.message : '解析数电发票失败', 'error');
    } finally {
      setEinvoiceParsing(false);
    }
  };

  const [postingInvoice, setPostingInvoice] = useState(false);
  const handleSaveParsedInvoice = async () => {
    if (postingInvoice) return;
    if (!parsedInvoice || !parsedInvoice.invoiceNo.trim()) {
      pushToast('请核对发票号码后再计入台账', 'warning');
      return;
    }
    if (API_MODE === 'remote') {
      const keyword = einvoiceContractNo.trim();
      if (!keyword) return pushToast('请输入关联合同号', 'warning');
      if (Math.round(parsedInvoice.totalAmount * 100) !== Math.round(parsedInvoice.amountExclTax * 100) + Math.round(parsedInvoice.taxAmount * 100)) {
        return pushToast('请核对价税合计', 'warning');
      }
      setPostingInvoice(true);
      try {
        const purchase = einvoiceDirection === 'purchase';
        const result = await (purchase ? listPurchaseOrders : listSalesContracts)({ keyword });
        const row = result.data.items.find(item => item.code === keyword);
        if (!row) throw new Error('未找到对应合同，请核对合同号和台账方向');
        await createInvoice({
          hub: purchase ? 'purchaseContracts' : 'salesContracts',
          contractId: row.id, contractCode: row.code, contractTotalAmount: row.amount || 0,
          currentInvoicedAmount: row.invoiceAmount || 0, amount: parsedInvoice.totalAmount,
          invoiceNo: parsedInvoice.invoiceNo.trim(), taxRate: parsedInvoice.taxRate,
          invoiceType: '数电发票', remark: `开票日期 ${parsedInvoice.issueDate}`,
          idempotencyKey: `einvoice-${einvoiceDirection}-${parsedInvoice.invoiceNo.trim()}`,
        });
        setEinvoiceOpen(false);
        setParsedInvoice(null);
        setEinvoiceContractNo('');
        setEinvoiceFileName('');
        setActiveTab('invoices');
        await loadInvoices();
        pushToast('发票已登记', 'success');
      } catch (e) {
        pushToast(e instanceof Error ? e.message : '登记失败', 'warning');
      } finally { setPostingInvoice(false); }
      return;
    }
    const created = appendLocalInvoiceLedger(parsedInvoice, {
      direction: einvoiceDirection,
      contractNo: einvoiceContractNo,
      sourceFileName: einvoiceFileName,
    });
    setInvoices((prev) => [created, ...prev]);
    setEinvoiceOpen(false);
    setParsedInvoice(null);
    setEinvoiceContractNo('');
    setEinvoiceFileName('');
    setActiveTab('invoices');
    pushToast(`发票 ${created.invoiceNo} 已计入全局台账`, 'success');
  };

  const handleDownloadDunning = async (item: ArAgingItem) => {
    setDownloadingDunningId(item.contractId);
    try {
      await downloadDunningPdf(item);
      setDownloadedDunningId(item.contractId);
      window.setTimeout(() => {
        setDownloadedDunningId((cur) => (cur === item.contractId ? null : cur));
      }, 2200);
      pushToast(`已下载《对账催款函》${item.contractNo}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '下载催款函失败', 'error');
    } finally {
      setDownloadingDunningId(null);
    }
  };

  const handleExportErp = async (template: 'kingdee' | 'yonyou') => {
    setExportingErp(true);
    try {
      await exportErpVouchers(month, template);
      pushToast(`已导出${template === 'kingdee' ? '金蝶' : '用友'}标准凭证（${month}）`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '导出凭证失败', 'error');
    } finally {
      setExportingErp(false);
    }
  };

  const handleGenerateCommissions = async () => {
    setGeneratingCommission(true);
    try {
      const res = await generateCommissions(month);
      setCommissions(res.data);
      pushToast(`已按 ${month} 实收净毛利生成提成核算单`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '生成提成核算单失败', 'error');
    } finally {
      setGeneratingCommission(false);
    }
  };

  const handleSyncPayroll = async (item: CommissionStatementItem) => {
    setSyncingCommissionId(item.id);
    try {
      const res = await syncCommissionToPayroll(item.id, user?.name || '财务');
      setCommissions((prev) => prev.map((c) => (c.id === item.id ? res.data : c)));
      if (drillCommission?.id === item.id) {
        setDrillCommission(res.data);
      }
      setRecentlySyncedId(item.id);
      window.setTimeout(() => {
        setRecentlySyncedId((cur) => (cur === item.id ? null : cur));
      }, 2800);
      pushToast(`已锁单并同步 ${item.employeeName} 提成至 ${item.periodMonth} 工资条`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '同步工资条失败', 'error');
    } finally {
      setSyncingCommissionId(null);
    }
  };

  return (
    <PageShell>
      {/* 单行核心工具条：页签切换 + 全局财务主操作（1280/1440 单行零挤压，窄屏优雅折行） */}
      <FilterToolbar className="md:sticky md:top-0 md:z-20 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between tabular-nums">
        <div className="min-w-0">
          <SegmentedTabs
            layoutId="finance-workspace-tabs"
            value={activeTab}
            onChange={(val) => {
              setActiveTab(val as FinanceWorkspaceTab);
              setKeyword('');
            }}
            className="!flex-nowrap overflow-x-auto"
            options={[
              {
                value: 'bank-pool',
                label: '待认领水单',
                count: bankMetrics.pendingCount,
                icon: <Banknote className="h-3.5 w-3.5" />,
              },
              {
                value: 'invoices',
                label: '发票台账',
                count: invoices.length || undefined,
                icon: <ReceiptText className="h-3.5 w-3.5" />,
              },
              {
                value: 'ar-aging',
                label: '应收账龄',
                count: arAging.summary.overdueCount || undefined,
                icon: <Clock3 className="h-3.5 w-3.5" />,
              },
              {
                value: 'commissions',
                label: '回款提成',
                icon: <Calculator className="h-3.5 w-3.5" />,
              },
            ]}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-1.5 sm:gap-2">
          {onSwitchToContracts && (
            <button
              type="button"
              onClick={onSwitchToContracts}
              className="oa-btn-ghost h-9 sm:h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>{contractBoardLabel}</span>
            </button>
          )}

          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setEinvoiceOpen(true)}
            className="oa-btn-subtle h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]"
          >
            <UploadCloud className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>识别发票</span>
          </button>

          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            disabled={exportingErp}
            menu={{
              items: [
                { key: 'kingdee', label: '导出金蝶 K3 / 云星空凭证', onClick: () => void handleExportErp('kingdee') },
                { key: 'yonyou', label: '导出用友 U8 / YonBIP凭证', onClick: () => void handleExportErp('yonyou') },
                ...(onSwitchToContracts
                  ? [
                      { type: 'divider' as const },
                      { key: 'contracts', label: `切换至${contractBoardLabel}`, onClick: onSwitchToContracts },
                    ]
                  : []),
              ],
            }}
          >
            <button type="button" disabled={exportingErp} className="oa-btn-ghost h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]">
              {exportingErp ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5 text-[#0F8A5F]" />}
              <span>导出凭证</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>
          </Dropdown>

          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setCreateReceiptOpen(true)}
            className="oa-btn-brand h-8 shrink-0 px-3 text-xs active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>登记水单</span>
          </button>
        </div>
      </FilterToolbar>

      {loadFailure === activeTab && (
        <div role="alert" className="mx-3 mt-3 flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-[#92400E] sm:mx-4 lg:mx-6">
          <span>本页数据未能更新，请重试</span>
          <button type="button" onClick={() => setRetrySeq((n) => n + 1)} className="oa-btn-ghost min-h-8 text-xs">重试</button>
        </div>
      )}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={activeTab} {...TAB_TRANSITION}>
          {/* 动态四格核心指标带 */}
          {activeTab === 'bank-pool' && (
            <MetricBand cols={4}>
              <MetricTile
                label="待认领 / 部分核销"
                value={bankMetrics.pendingCount}
                unit="笔"
                subLabel={`公户水单共 ${receipts.length} 笔`}
                icon={<Banknote className="h-3.5 w-3.5" />}
                tone={bankMetrics.pendingCount > 0 ? 'amber' : 'emerald'}
                active={receiptStatusFilter === 'pending'}
                onClick={() =>
                  setReceiptStatusFilter((prev) => (prev === 'pending' ? 'all' : 'pending'))
                }
              />
              <MetricTile
                label="待分配余额"
                value={fmtWan(bankMetrics.remainingTotal)}
                subLabel={fmtMoney(bankMetrics.remainingTotal)}
                icon={<Wallet className="h-3.5 w-3.5" />}
                tone="brand"
                highlight
              />
              <MetricTile
                label="池内到账总额"
                value={fmtWan(bankMetrics.totalInflow)}
                subLabel={fmtMoney(bankMetrics.totalInflow)}
                icon={<Layers className="h-3.5 w-3.5" />}
                tone="teal"
              />
              <MetricTile
                label="水单核销进度"
                value={`${bankMetrics.rate}%`}
                progress={bankMetrics.rate}
                subLabel="已拆分核销占比"
                icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                tone="emerald"
                active={receiptStatusFilter === 'allocated'}
                onClick={() =>
                  setReceiptStatusFilter((prev) => (prev === 'allocated' ? 'all' : 'allocated'))
                }
              />
            </MetricBand>
          )}

          {activeTab === 'invoices' && (
            <MetricBand cols={4}>
              <MetricTile
                label="台账发票数"
                value={invoiceMetrics.count}
                unit="张"
                subLabel={`${month} 归档记录`}
                icon={<ReceiptText className="h-3.5 w-3.5" />}
                tone="brand"
                active={invoiceDirection === 'all'}
                onClick={() => setInvoiceDirection('all')}
              />
              <MetricTile
                label="销项价税合计"
                value={fmtWan(invoiceMetrics.salesTotal)}
                subLabel={fmtMoney(invoiceMetrics.salesTotal)}
                icon={<FileCheck2 className="h-3.5 w-3.5" />}
                tone="emerald"
                active={invoiceDirection === 'sales'}
                onClick={() =>
                  setInvoiceDirection((prev) => (prev === 'sales' ? 'all' : 'sales'))
                }
              />
              <MetricTile
                label="进项价税合计"
                value={fmtWan(invoiceMetrics.purchaseTotal)}
                subLabel={fmtMoney(invoiceMetrics.purchaseTotal)}
                icon={<FileText className="h-3.5 w-3.5" />}
                tone="teal"
                active={invoiceDirection === 'purchase'}
                onClick={() =>
                  setInvoiceDirection((prev) => (prev === 'purchase' ? 'all' : 'purchase'))
                }
              />
              <MetricTile
                label="销进项税额差"
                value={fmtMoney(invoiceMetrics.netTax)}
                subLabel="销项税额减进项税额"
                icon={<Calculator className="h-3.5 w-3.5" />}
                tone="amber"
              />
            </MetricBand>
          )}

          {activeTab === 'ar-aging' && (
            <MetricBand cols={4}>
              <MetricTile
                label="应收未收总额"
                value={fmtWan(arAging.summary.totalUnpaid)}
                subLabel={fmtMoney(arAging.summary.totalUnpaid)}
                icon={<Wallet className="h-3.5 w-3.5" />}
                tone="brand"
                active={agingFilter === 'all' && agingBucketFilter === 'all'}
                onClick={() => {
                  setAgingFilter('all');
                  setAgingBucketFilter('all');
                }}
              />
              <MetricTile
                label="尚未到期应收"
                value={fmtWan(arAging.summary.notDue)}
                subLabel={fmtMoney(arAging.summary.notDue)}
                icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                tone="emerald"
                active={agingBucketFilter === 'notDue'}
                onClick={() => {
                  setAgingFilter('all');
                  setAgingBucketFilter((prev) => (prev === 'notDue' ? 'all' : 'notDue'));
                }}
              />
              <MetricTile
                label="已逾期应收"
                value={fmtWan(arAging.summary.totalUnpaid - arAging.summary.notDue)}
                subLabel={`共 ${arAging.summary.overdueCount} 份逾期合同`}
                icon={<Clock3 className="h-3.5 w-3.5" />}
                tone={arAging.summary.overdueCount > 0 ? 'amber' : 'emerald'}
                active={agingFilter === 'overdue' && agingBucketFilter === 'all'}
                onClick={() => {
                  setAgingBucketFilter('all');
                  setAgingFilter((prev) => (prev === 'overdue' ? 'all' : 'overdue'));
                }}
              />
              <MetricTile
                label="逾期 90 天以上"
                value={fmtWan(arAging.summary.d90Plus)}
                subLabel={fmtMoney(arAging.summary.d90Plus)}
                icon={<AlertTriangle className="h-3.5 w-3.5" />}
                tone={arAging.summary.d90Plus > 0 ? 'rose' : 'emerald'}
                highlight={arAging.summary.d90Plus > 0}
                active={agingBucketFilter === 'd90Plus'}
                onClick={() => {
                  setAgingFilter('all');
                  setAgingBucketFilter((prev) => (prev === 'd90Plus' ? 'all' : 'd90Plus'));
                }}
              />
            </MetricBand>
          )}

          {activeTab === 'commissions' && (
            <MetricBand cols={4}>
              <MetricTile
                label="核算人员"
                value={commissions.length}
                unit="人"
                subLabel={`已锁单同步 ${commissionMetrics.synced} 人`}
                icon={<Calculator className="h-3.5 w-3.5" />}
                tone="brand"
              />
              <MetricTile
                label="本月有效回款"
                value={fmtWan(commissionMetrics.collected)}
                subLabel={fmtMoney(commissionMetrics.collected)}
                icon={<Banknote className="h-3.5 w-3.5" />}
                tone="teal"
              />
              <MetricTile
                label="实收净毛利"
                value={fmtWan(commissionMetrics.profit)}
                subLabel="已扣采购成本与项目报销"
                icon={<Layers className="h-3.5 w-3.5" />}
                tone="emerald"
              />
              <MetricTile
                label="应发提成合计"
                value={fmtMoney(commissionMetrics.payout)}
                subLabel={`${month} 提成核算`}
                icon={<Wallet className="h-3.5 w-3.5" />}
                tone="amber"
                highlight
              />
            </MetricBand>
          )}

          {/* 主体内容区（与 MetricBand 严格对齐 px-3 sm:px-4 lg:px-6） */}
          <div className="space-y-3.5 px-3 pb-8 sm:px-4 lg:px-6">
            {/* ================= TAB 1: 待认领水单 ================= */}
            {activeTab === 'bank-pool' && (
              <DataTableCard className="!mx-0 !my-0">
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-5 sm:py-3">
                  <FilterPillGroup
                    layoutId="bank-pool-status-filter"
                    value={receiptStatusFilter}
                    onChange={setReceiptStatusFilter}
                    options={[
                      { value: 'all', label: '全部水单', count: receipts.length },
                      {
                        value: 'pending',
                        label: '待认领',
                        count: receipts.filter((r) => r.status === 'pending').length,
                      },
                      {
                        value: 'partial',
                        label: '部分认领',
                        count: receipts.filter((r) => r.status === 'partial').length,
                      },
                      {
                        value: 'allocated',
                        label: '已结清',
                        count: receipts.filter((r) => r.status === 'allocated').length,
                      },
                    ]}
                  />
                  <SearchPillInput
                    value={keyword}
                    onChange={setKeyword}
                    placeholder="搜银行流水号 / 付款方 / 摘要"
                    widthClass="w-full sm:w-64"
                  />
                </div>

                {/* 桌面端表格 */}
                <div role="region" aria-label="水单列表" tabIndex={0} className="hidden overflow-x-auto focus-visible:outline-[#2356D8] md:block">
                  <table className="oa-table w-full min-w-[850px] text-xs">
                    <thead>
                      <tr>
                        <th className="py-2.5 pl-5 pr-3">交易日期</th>
                        <th className="px-3 py-2.5">银行流水号</th>
                        <th className="px-3 py-2.5">付款方户名</th>
                        <th className="px-3 py-2.5">收款账户 / 摘要</th>
                        <th className="px-3 py-2.5 text-right">到账金额</th>
                        <th className="px-3 py-2.5 text-right">待认领余额</th>
                        <th className="px-3 py-2.5">核销状态</th>
                        <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {receiptsLoading ? (
                        <TableSkeletonRows cols={8} rows={5} />
                      ) : filteredReceipts.length === 0 ? (
                        <tr>
                          <td colSpan={8}>
                            <EmptyState
                              icon={<Banknote className="h-5 w-5 text-[#2356D8]" />}
                              title={keyword || receiptStatusFilter !== 'all' ? '未找到匹配的公户水单' : '暂无公户水单记录'}
                              action={
                                keyword || receiptStatusFilter !== 'all' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setKeyword('');
                                      setReceiptStatusFilter('all');
                                    }}
                                    className="oa-btn-ghost h-8 px-3 text-xs"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    重置筛选
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setCreateReceiptOpen(true)}
                                    className="oa-btn-brand h-8 px-3.5 text-xs"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                    登记首笔水单
                                  </button>
                                )
                              }
                            />
                          </td>
                        </tr>
                      ) : (
                        filteredReceipts.map((row) => (
                          <tr key={row.id} className="oa-row">
                            <td className="whitespace-nowrap py-3 pl-5 pr-3 font-mono tabular-nums text-slate-600">
                              {row.tradeDate}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <CodeChip value={row.bankFlowNo} />
                            </td>
                            <td className="max-w-[220px] truncate px-3 py-3 font-semibold text-slate-900">
                              {row.payerName}
                            </td>
                            <td className="max-w-[240px] px-3 py-3">
                              <div className="truncate text-slate-700">{row.bankAccountName}</div>
                              <div className="mt-0.5 truncate text-[11px] text-slate-400">{row.summary}</div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                              {fmtMoney(row.totalAmount)}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums">
                              <span
                                className={
                                  row.remainingAmount > 0
                                    ? 'font-bold text-[#1D46B8]'
                                    : 'text-slate-400'
                                }
                              >
                                {fmtMoney(row.remainingAmount)}
                              </span>
                              {row.allocatedAmount > 0 && (
                                <div className="text-[10.5px] text-[#0F8A5F]">
                                  已核销 {fmtMoney(row.allocatedAmount)}
                                </div>
                              )}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3">
                              <StatusBadge value={RECEIPT_STATUS_LABEL[row.status]} />
                            </td>
                            <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {row.allocations.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setHistoryReceipt(row)}
                                    className="oa-btn-ghost h-7 px-2 text-[11px] active:scale-[0.98]"
                                  >
                                    明细 ({row.allocations.length})
                                  </button>
                                )}
                                {row.remainingAmount > 0 ? (
                                  <ActionPill variant="brand" onClick={() => openAllocateModal(row)}>
                                    拆分认领
                                  </ActionPill>
                                ) : (
                                  <span className="text-[11px] font-medium text-[#0F8A5F]">已结清</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* 手机端卡片流 */}
                {receiptsLoading ? (
                  <MobileCardSkeleton count={3} />
                ) : (
                  <div className="divide-y divide-[#EDF2F7] md:hidden">
                    {filteredReceipts.length === 0 ? (
                      <EmptyState
                        icon={<Banknote className="h-5 w-5 text-[#2356D8]" />}
                        title={keyword || receiptStatusFilter !== 'all' ? '未找到匹配水单' : '暂无公户水单'}
                        action={
                          keyword || receiptStatusFilter !== 'all' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setKeyword('');
                                setReceiptStatusFilter('all');
                              }}
                              className="oa-btn-ghost h-8 px-3 text-xs"
                            >
                              重置筛选
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setCreateReceiptOpen(true)}
                              className="oa-btn-brand h-8 px-3.5 text-xs"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              登记水单
                            </button>
                          )
                        }
                      />
                    ) : (
                      filteredReceipts.map((row) => (
                        <div key={row.id} className="space-y-2.5 p-3.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold text-slate-900">{row.payerName}</div>
                              <div className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-slate-400">
                                {row.tradeDate} · {row.bankFlowNo}
                              </div>
                            </div>
                            <StatusBadge value={RECEIPT_STATUS_LABEL[row.status]} />
                          </div>
                          {row.summary && (
                            <div className="truncate text-[11.5px] text-slate-500">{row.summary}</div>
                          )}
                          <div className="flex items-center justify-between border-y border-[#EDF2F7] py-2 font-mono tabular-nums">
                            <div>
                              <span className="font-sans text-[11px] text-slate-400">到账 </span>
                              <span className="font-semibold text-slate-800">{fmtMoney(row.totalAmount)}</span>
                            </div>
                            <div>
                              <span className="font-sans text-[11px] text-slate-400">余额 </span>
                              <span className={row.remainingAmount > 0 ? 'font-bold text-[#1D46B8]' : 'text-slate-400'}>
                                {fmtMoney(row.remainingAmount)}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2">
                            {row.allocations.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setHistoryReceipt(row)}
                                className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
                              >
                                明细 ({row.allocations.length})
                              </button>
                            )}
                            {row.remainingAmount > 0 ? (
                              <button
                                type="button"
                                onClick={() => openAllocateModal(row)}
                                className="oa-btn-brand h-8 px-3 text-xs active:scale-[0.98]"
                              >
                                拆分认领
                              </button>
                            ) : (
                              <span className="text-[11px] font-medium text-[#0F8A5F]">已结清</span>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </DataTableCard>
            )}

            {/* ================= TAB 2: 全局发票台账 ================= */}
            {activeTab === 'invoices' && (
              <div className="space-y-3.5">
                {/* 拖拽识别条 */}
                <div
                  role="button"
                  aria-busy={einvoiceParsing}
                  aria-disabled={einvoiceParsing || postingInvoice}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (einvoiceParsing || postingInvoice) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      einvoiceInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setEinvoiceDragging(true);
                  }}
                  onDragLeave={() => setEinvoiceDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setEinvoiceDragging(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleEinvoiceFile(f);
                  }}
                  onClick={() => !einvoiceParsing && !postingInvoice && einvoiceInputRef.current?.click()}
                  className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed px-4 py-3 text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
                    einvoiceDragging
                      ? 'border-[#2356D8] bg-[#EEF3FF] shadow-[0_0_0_3px_rgba(35,86,216,0.10)]'
                      : 'border-[#CBD5E1] bg-white hover:border-[#2356D8] hover:bg-[#F8FAFF]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]">
                      {einvoiceParsing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <UploadCloud className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900">
                        {einvoiceParsing ? '正在提取票面信息…' : '拖入数电发票 PDF / XML 快速识别入账'}
                      </div>
                    </div>
                  </div>
                  <span className="oa-btn-subtle h-7 shrink-0 px-2.5 text-[11px]">选择文件</span>
                </div>

                <DataTableCard className="!mx-0 !my-0">
                  <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-5 sm:py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <FilterPillGroup
                        layoutId="invoice-direction-filter"
                        value={invoiceDirection}
                        onChange={(v) => setInvoiceDirection(v as 'all' | 'sales' | 'purchase')}
                        options={[
                          { value: 'all', label: '全部发票', count: invoices.length },
                          {
                            value: 'sales',
                            label: '销项',
                            count: invoices.filter((i) => i.direction === 'sales').length,
                          },
                          {
                            value: 'purchase',
                            label: '进项',
                            count: invoices.filter((i) => i.direction === 'purchase').length,
                          },
                        ]}
                      />
                      <input
                        type="month"
                        aria-label="筛选发票月份"
                        value={month}
                        onChange={(e) => setMonth(e.target.value)}
                        className="oa-input h-8 w-36 text-xs tabular-nums"
                      />
                    </div>
                    <SearchPillInput
                      value={keyword}
                      onChange={setKeyword}
                      placeholder="搜发票号 / 抬头 / 合同号"
                      widthClass="w-full sm:w-64"
                    />
                  </div>

                  <div role="region" aria-label="发票台账" tabIndex={0} className="hidden overflow-x-auto focus-visible:outline-[#2356D8] md:block">
                    <table className="oa-table w-full min-w-[940px] text-xs">
                      <thead>
                        <tr>
                          <th className="py-2.5 pl-5 pr-3">方向</th>
                          <th className="px-3 py-2.5">发票号码</th>
                          <th className="px-3 py-2.5">{API_MODE === 'remote' ? '登记日期' : '开票日期'}</th>
                          <th className="px-3 py-2.5">购 / 销对方抬头</th>
                          <th className="px-3 py-2.5">关联合同</th>
                          <th className="px-3 py-2.5 text-right">税率</th>
                          <th className="px-3 py-2.5 text-right">不含税金额</th>
                          <th className="px-3 py-2.5 text-right">税额</th>
                          <th className="px-3 py-2.5 text-right">价税合计</th>
                          <th className="py-2.5 pl-3 pr-5">状态</th>
                        </tr>
                      </thead>
                      <tbody>
                        {invoicesLoading ? (
                          <TableSkeletonRows cols={10} rows={5} />
                        ) : filteredInvoices.length === 0 ? (
                          <tr>
                            <td colSpan={10}>
                              <EmptyState
                                icon={<ReceiptText className="h-5 w-5 text-[#2356D8]" />}
                                title={`${month} 暂无匹配发票记录`}
                                action={
                                  keyword || invoiceDirection !== 'all' ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setKeyword('');
                                        setInvoiceDirection('all');
                                      }}
                                      className="oa-btn-ghost h-8 px-3 text-xs"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" />
                                      重置筛选
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setEinvoiceOpen(true)}
                                      className="oa-btn-brand h-8 px-3.5 text-xs"
                                    >
                                      <UploadCloud className="h-3.5 w-3.5" />
                                      识别数电发票
                                    </button>
                                  )
                                }
                              />
                            </td>
                          </tr>
                        ) : (
                          filteredInvoices.map((inv) => (
                            <tr key={inv.id} className="oa-row">
                              <td className="whitespace-nowrap py-3 pl-5 pr-3">
                                <span
                                  className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                                    inv.direction === 'sales'
                                      ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                                      : 'bg-cyan-50 text-[#0E7490] ring-cyan-200'
                                  }`}
                                >
                                  {inv.direction === 'sales' ? '销项' : '进项'}
                                </span>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                <CodeChip value={inv.invoiceNo} />
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 font-mono tabular-nums text-slate-600">
                                {inv.issueDate}
                              </td>
                              <td className="max-w-[220px] truncate px-3 py-3 font-semibold text-slate-900">
                                {inv.counterpartyName}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] text-slate-500">
                                {inv.contractNo ? <CodeChip value={inv.contractNo} /> : '—'}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-slate-600">
                                {inv.taxRate}%
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                                {fmtMoney(inv.amountExclTax)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-slate-600">
                                {fmtMoney(inv.taxAmount)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-bold tabular-nums text-slate-900">
                                {fmtMoney(inv.totalAmount)}
                              </td>
                              <td className="whitespace-nowrap py-3 pl-3 pr-5">
                                <StatusBadge value={inv.status === '已认证抵扣' ? '已完成' : '已审批'} />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {invoicesLoading ? (
                    <MobileCardSkeleton count={3} />
                  ) : (
                    <div className="divide-y divide-[#EDF2F7] md:hidden">
                      {filteredInvoices.length === 0 ? (
                        <EmptyState
                          icon={<ReceiptText className="h-5 w-5 text-[#2356D8]" />}
                              title={`${month} 暂无匹配发票记录`}
                              action={
                                keyword || invoiceDirection !== 'all' ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setKeyword('');
                                      setInvoiceDirection('all');
                                    }}
                                    className="oa-btn-ghost h-8 px-3 text-xs"
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    重置筛选
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setEinvoiceOpen(true)}
                                    className="oa-btn-brand h-8 px-3.5 text-xs"
                                  >
                                    <UploadCloud className="h-3.5 w-3.5" />
                                    识别数电发票
                                  </button>
                                )
                              }
                        />
                      ) : (
                        filteredInvoices.map((inv) => (
                          <div key={inv.id} className="space-y-2 p-3.5 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-semibold text-slate-900">
                                  {inv.counterpartyName}
                                </div>
                                <div className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-slate-400">
                                  {inv.invoiceNo} · {inv.issueDate}
                                </div>
                              </div>
                              <span className="shrink-0 font-mono font-bold tabular-nums text-[#1D46B8]">
                                {fmtMoney(inv.totalAmount)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                                    inv.direction === 'sales'
                                      ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                                      : 'bg-cyan-50 text-[#0E7490] ring-cyan-200'
                                  }`}
                                >
                                  {inv.direction === 'sales' ? '销项' : '进项'}
                                </span>
                                <span className="font-mono tabular-nums">税率 {inv.taxRate}%</span>
                                <span className="font-mono tabular-nums">税额 {fmtMoney(inv.taxAmount)}</span>
                              </div>
                              <StatusBadge value={inv.status === '已认证抵扣' ? '已完成' : '已审批'} />
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </DataTableCard>
              </div>
            )}

            {/* ================= TAB 3: 应收账龄与催款 ================= */}
            {activeTab === 'ar-aging' && (
              <div className="space-y-3.5">
                {/* 五档账龄结构条（支持点击任意分桶筛选下表） */}
                <div className="rounded-xl border border-[#DCE4F0] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">账龄结构分布</span>
                      {agingBucketFilter !== 'all' && (
                        <button
                          type="button"
                          onClick={() => setAgingBucketFilter('all')}
                          className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FF]"
                        >
                          <span>清除分桶筛选</span>
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-slate-500">
                      总未收 <strong className="text-slate-900">{fmtMoney(arAging.summary.totalUnpaid)}</strong>
                    </span>
                  </div>
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                    {(
                      [
                        { key: 'notDue' as const, val: arAging.summary.notDue, cls: 'bg-[#0F8A5F]' },
                        { key: 'd1_30' as const, val: arAging.summary.d1_30, cls: 'bg-[#2356D8]' },
                        { key: 'd31_60' as const, val: arAging.summary.d31_60, cls: 'bg-[#D97706]' },
                        { key: 'd61_90' as const, val: arAging.summary.d61_90, cls: 'bg-[#EA580C]' },
                        { key: 'd90Plus' as const, val: arAging.summary.d90Plus, cls: 'bg-[#DC2626]' },
                      ] as const
                    ).map((seg) => {
                      const pct =
                        arAging.summary.totalUnpaid > 0
                          ? (seg.val / arAging.summary.totalUnpaid) * 100
                          : 0;
                      if (pct <= 0) return null;
                      const dimmed = agingBucketFilter !== 'all' && agingBucketFilter !== seg.key;
                      return (
                        <motion.div
                          key={seg.key}
                          initial={{ width: 0 }}
                          animate={{ width: `${pct}%`, opacity: dimmed ? 0.25 : 1 }}
                          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                          className={`h-full ${seg.cls}`}
                        />
                      );
                    })}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11.5px] sm:grid-cols-5">
                    {(
                      [
                        { key: 'notDue' as const, label: '未到期', val: arAging.summary.notDue, dot: 'bg-[#0F8A5F]' },
                        { key: 'd1_30' as const, label: '1-30 天', val: arAging.summary.d1_30, dot: 'bg-[#2356D8]' },
                        { key: 'd31_60' as const, label: '31-60 天', val: arAging.summary.d31_60, dot: 'bg-[#D97706]' },
                        { key: 'd61_90' as const, label: '61-90 天', val: arAging.summary.d61_90, dot: 'bg-[#EA580C]' },
                        { key: 'd90Plus' as const, label: '90 天+', val: arAging.summary.d90Plus, dot: 'bg-[#DC2626]' },
                      ] as const
                    ).map((b) => {
                      const active = agingBucketFilter === b.key;
                      const pct =
                        arAging.summary.totalUnpaid > 0
                          ? Math.round((b.val / arAging.summary.totalUnpaid) * 100)
                          : 0;
                      return (
                        <button
                          key={b.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            setAgingFilter('all');
                            setAgingBucketFilter((cur) => (cur === b.key ? 'all' : b.key));
                          }}
                          className={`flex items-center justify-between gap-1.5 rounded-lg px-2.5 py-2 text-left transition active:scale-[0.98] ${
                            active
                              ? 'bg-[#EEF3FF] ring-1 ring-inset ring-[#93B4FD]'
                              : 'bg-[#F7F9FC] hover:bg-[#EEF2F7]/80'
                          }`}
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5 truncate text-slate-600">
                            <span className={`h-2 w-2 shrink-0 rounded-full ${b.dot}`} />
                            <span className="truncate">{b.label}</span>
                          </span>
                          <span className="shrink-0 text-right font-mono tabular-nums">
                            <span className="font-semibold text-slate-900">{fmtWan(b.val)}</span>
                            <span className="ml-1 text-[10px] text-slate-400">{pct}%</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <DataTableCard className="!mx-0 !my-0">
                  <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-5 sm:py-3">
                    <FilterPillGroup
                      layoutId="ar-aging-filter"
                      value={agingFilter}
                      onChange={(v) => {
                        setAgingBucketFilter('all');
                        setAgingFilter(v as 'all' | 'overdue' | 'high');
                      }}
                      options={[
                        { value: 'all', label: '全部应收', count: arAging.items.length },
                        {
                          value: 'overdue',
                          label: '已逾期',
                          count: arAging.items.filter((i) => i.overdueDays > 0).length,
                        },
                        {
                          value: 'high',
                          label: '高危 60天+',
                          count: arAging.items.filter((i) => i.overdueDays > 60).length,
                        },
                      ]}
                    />
                    <SearchPillInput
                      value={keyword}
                      onChange={setKeyword}
                      placeholder="搜合同号 / 客户 / 负责人"
                      widthClass="w-full sm:w-64"
                    />
                  </div>

                  <div role="region" aria-label="应收账龄明细" tabIndex={0} className="hidden overflow-x-auto focus-visible:outline-[#2356D8] md:block">
                    <table className="oa-table w-full min-w-[920px] text-xs">
                      <thead>
                        <tr>
                          <th className="py-2.5 pl-5 pr-3">合同编号</th>
                          <th className="px-3 py-2.5">客户与合同名称</th>
                          <th className="px-3 py-2.5">负责人</th>
                          <th className="px-3 py-2.5 text-right">未到期</th>
                          <th className="px-3 py-2.5 text-right">1-30天</th>
                          <th className="px-3 py-2.5 text-right">31-60天</th>
                          <th className="px-3 py-2.5 text-right">61-90天</th>
                          <th className="px-3 py-2.5 text-right">90天+</th>
                          <th className="py-2.5 pl-3 pr-5 text-right">催款函</th>
                        </tr>
                      </thead>
                      <tbody>
                        {agingLoading ? (
                          <TableSkeletonRows cols={9} rows={5} />
                        ) : filteredAging.length === 0 ? (
                          <tr>
                            <td colSpan={9}>
                              <EmptyState
                                icon={<CheckCircle2 className="h-5 w-5 text-[#0F8A5F]" />}
                                title="当前筛选下无应收账款"
                                action={
                                  keyword || agingFilter !== 'all' || agingBucketFilter !== 'all' ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setKeyword('');
                                        setAgingFilter('all');
                                        setAgingBucketFilter('all');
                                      }}
                                      className="oa-btn-ghost h-8 px-3 text-xs"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" />
                                      查看全部应收
                                    </button>
                                  ) : undefined
                                }
                              />
                            </td>
                          </tr>
                        ) : (
                          filteredAging.map((row) => {
                            const isDownloaded = downloadedDunningId === row.contractId;
                            return (
                              <tr key={row.contractId} className="oa-row">
                                <td className="whitespace-nowrap py-3 pl-5 pr-3">
                                  <CodeChip value={row.contractNo} />
                                  <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-slate-400">
                                    到期 {row.dueDate}
                                  </div>
                                </td>
                                <td className="max-w-[240px] px-3 py-3">
                                  <div className="truncate font-semibold text-slate-900">{row.customerName}</div>
                                  <div className="mt-0.5 truncate text-[11px] text-slate-500">
                                    {row.contractTitle}
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3">
                                  <AvatarChip name={row.salesOwner || '未分配'} showName size="sm" />
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-[#0F8A5F]">
                                  {row.notDue > 0 ? fmtMoney(row.notDue) : <span className="text-slate-300">—</span>}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-[#1D46B8]">
                                  {row.d1_30 > 0 ? fmtMoney(row.d1_30) : <span className="text-slate-300">—</span>}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-[#B45309]">
                                  {row.d31_60 > 0 ? fmtMoney(row.d31_60) : <span className="text-slate-300">—</span>}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-[#C2410C]">
                                  {row.d61_90 > 0 ? fmtMoney(row.d61_90) : <span className="text-slate-300">—</span>}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-mono font-bold tabular-nums text-[#DC2626]">
                                  {row.d90Plus > 0 ? fmtMoney(row.d90Plus) : <span className="text-slate-300">—</span>}
                                </td>
                                <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                                  <button
                                    type="button"
                                    disabled={downloadingDunningId === row.contractId}
                                    onClick={() => void handleDownloadDunning(row)}
                                    className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition active:scale-[0.98] ${
                                      isDownloaded
                                        ? 'border border-emerald-200 bg-emerald-50 text-[#0F8A5F]'
                                        : 'oa-btn-subtle'
                                    }`}
                                  >
                                    {downloadingDunningId === row.contractId ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : isDownloaded ? (
                                      <Check className="h-3 w-3" />
                                    ) : (
                                      <Download className="h-3 w-3 text-[#2356D8]" />
                                    )}
                                    <span>{isDownloaded ? '已下载' : '催款函'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {agingLoading ? (
                    <MobileCardSkeleton count={3} />
                  ) : (
                    <div className="divide-y divide-[#EDF2F7] md:hidden">
                      {filteredAging.length === 0 ? (
                        <EmptyState
                          icon={<CheckCircle2 className="h-5 w-5 text-[#0F8A5F]" />}
                          title="当前筛选下无应收账款"
                          action={
                            keyword || agingFilter !== 'all' || agingBucketFilter !== 'all' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setKeyword('');
                                  setAgingFilter('all');
                                  setAgingBucketFilter('all');
                                }}
                                className="oa-btn-ghost h-8 px-3 text-xs"
                              >
                                查看全部
                              </button>
                            ) : undefined
                          }
                        />
                      ) : (
                        filteredAging.map((row) => {
                          const isDownloaded = downloadedDunningId === row.contractId;
                          return (
                            <div key={row.contractId} className="space-y-2 p-3.5 text-xs">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="truncate font-semibold text-slate-900">{row.customerName}</div>
                                  <div className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-slate-400">
                                    {row.contractNo} · 到期 {row.dueDate}
                                  </div>
                                </div>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                                    row.overdueDays > 60
                                      ? 'bg-rose-50 text-[#DC2626]'
                                      : row.overdueDays > 0
                                      ? 'bg-amber-50 text-[#B45309]'
                                      : 'bg-emerald-50 text-[#0F8A5F]'
                                  }`}
                                >
                                  {row.overdueDays > 0 ? `逾期 ${row.overdueDays} 天` : '未到期'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between border-t border-[#EDF2F7] pt-2">
                                <span className="font-mono font-bold tabular-nums text-slate-900">
                                  未收 {fmtMoney(row.unpaidAmount)}
                                </span>
                                <button
                                  type="button"
                                  disabled={downloadingDunningId === row.contractId}
                                  onClick={() => void handleDownloadDunning(row)}
                                  className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium active:scale-[0.98] ${
                                    isDownloaded
                                      ? 'border border-emerald-200 bg-emerald-50 text-[#0F8A5F]'
                                      : 'oa-btn-subtle'
                                  }`}
                                >
                                  {downloadingDunningId === row.contractId ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : isDownloaded ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Download className="h-3.5 w-3.5 text-[#2356D8]" />
                                  )}
                                  <span>{isDownloaded ? '已下载' : '催款函 PDF'}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </DataTableCard>
              </div>
            )}

            {/* ================= TAB 4: 回款提成核算 ================= */}
            {activeTab === 'commissions' && (
              <DataTableCard className="!mx-0 !my-0">
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#EDF2F7] px-3.5 py-2.5 sm:px-5 sm:py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="month"
                      aria-label="选择核算月份"
                      value={month}
                      onChange={(e) => setMonth(e.target.value)}
                      className="oa-input h-8 w-36 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={generatingCommission}
                      onClick={() => void handleGenerateCommissions()}
                      className="oa-btn-subtle h-8 px-3 text-xs active:scale-[0.98]"
                    >
                      {generatingCommission ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5 text-[#2356D8]" />
                      )}
                      <span>{generatingCommission ? '核算中...' : '生成本月提成'}</span>
                    </button>
                  </div>
                  <SearchPillInput
                    value={keyword}
                    onChange={setKeyword}
                    placeholder="搜员工姓名 / 部门 / 序列"
                    widthClass="w-full sm:w-64"
                  />
                </div>

                <div role="region" aria-label="回款提成列表" tabIndex={0} className="hidden overflow-x-auto focus-visible:outline-[#2356D8] md:block">
                  <table className="oa-table w-full min-w-[860px] text-xs">
                    <thead>
                      <tr>
                        <th className="py-2.5 pl-5 pr-3">员工</th>
                        <th className="px-3 py-2.5">岗位序列</th>
                        <th className="px-3 py-2.5 text-right">本月有效回款</th>
                        <th className="px-3 py-2.5 text-right">扣减后净毛利</th>
                        <th className="px-3 py-2.5 text-right">提成比例</th>
                        <th className="px-3 py-2.5 text-right">应发提成额</th>
                        <th className="px-3 py-2.5">状态</th>
                        <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody>
                      {commissionsLoading ? (
                        <TableSkeletonRows cols={8} rows={5} />
                      ) : filteredCommissions.length === 0 ? (
                        <tr>
                          <td colSpan={8}>
                            <EmptyState
                              icon={<Calculator className="h-5 w-5 text-[#2356D8]" />}
                              title={keyword ? '未找到匹配的提成核算单' : `${month} 暂无提成核算记录`}
                              action={
                                keyword ? (
                                  <button
                                    type="button"
                                    onClick={() => setKeyword('')}
                                    className="oa-btn-ghost h-8 px-3 text-xs"
                                  >
                                    清空搜索
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={generatingCommission}
                                    onClick={() => void handleGenerateCommissions()}
                                    className="oa-btn-brand h-8 px-3.5 text-xs"
                                  >
                                    <RefreshCw className="h-3.5 w-3.5" />
                                    生成本月提成
                                  </button>
                                )
                              }
                            />
                          </td>
                        </tr>
                      ) : (
                        filteredCommissions.map((row) => {
                          const isLocked = row.status === 'synced' || row.status === 'locked';
                          const justSynced = recentlySyncedId === row.id;
                          return (
                            <tr
                              key={row.id}
                              className={`oa-row transition-colors ${justSynced ? '!bg-emerald-50/60' : ''}`}
                            >
                              <td className="whitespace-nowrap py-3 pl-5 pr-3">
                                <AvatarChip name={row.employeeName} showName size="sm" />
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                                <div>{row.roleTrack}</div>
                                {row.deptName && (
                                  <div className="text-[10.5px] text-slate-400">
                                    {row.deptName.split('（')[0]}
                                  </div>
                                )}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-slate-800">
                                {fmtMoney(row.collectedAmount)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-[#0F8A5F]">
                                {fmtMoney(row.realizedNetProfit)}
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right font-mono tabular-nums text-slate-600">
                                {(row.commissionRate * 100).toFixed(1)}%
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => setDrillCommission(row)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 py-1 font-mono font-bold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#DCE7FF] active:scale-[0.98]"
                                >
                                  <span>{fmtMoney(row.commissionAmount)}</span>
                                  <ArrowUpRight className="h-3.5 w-3.5" />
                                </button>
                              </td>
                              <td className="whitespace-nowrap px-3 py-3">
                                <StatusBadge value={isLocked ? '已同步' : '草稿'} />
                              </td>
                              <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setDrillCommission(row)}
                                    className="oa-btn-ghost h-7 px-2 text-[11px] active:scale-[0.98]"
                                  >
                                    明细
                                  </button>
                                  {!isLocked ? (
                                    <ActionPill
                                      variant="brand"
                                      disabled={syncingCommissionId === row.id}
                                      onClick={() => void handleSyncPayroll(row)}
                                    >
                                      {syncingCommissionId === row.id ? '同步中...' : '锁单同步'}
                                    </ActionPill>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F8A5F]">
                                      <Lock className="h-3 w-3" />
                                      已锁单
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {commissionsLoading ? (
                  <MobileCardSkeleton count={3} />
                ) : (
                  <div className="divide-y divide-[#EDF2F7] md:hidden">
                    {filteredCommissions.length === 0 ? (
                      <EmptyState
                        icon={<Calculator className="h-5 w-5 text-[#2356D8]" />}
                            title={keyword ? '未找到匹配的提成核算单' : `${month} 暂无提成核算记录`}
                            action={
                              keyword ? (
                                <button
                                  type="button"
                                  onClick={() => setKeyword('')}
                                  className="oa-btn-ghost h-8 px-3 text-xs"
                                >
                                  清空搜索
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={generatingCommission}
                                  onClick={() => void handleGenerateCommissions()}
                                  className="oa-btn-brand h-8 px-3.5 text-xs"
                                >
                                  <RefreshCw className="h-3.5 w-3.5" />
                                  生成本月提成
                                </button>
                              )
                            }
                      />
                    ) : (
                      filteredCommissions.map((row) => {
                        const isLocked = row.status === 'synced' || row.status === 'locked';
                        return (
                          <div key={row.id} className="space-y-2.5 p-3.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <AvatarChip name={row.employeeName} showName size="sm" />
                              <StatusBadge value={isLocked ? '已同步' : '草稿'} />
                            </div>
                            <div className="grid grid-cols-3 gap-2 border-y border-[#EDF2F7] py-2 font-mono tabular-nums">
                              <div>
                                <div className="font-sans text-[10.5px] text-slate-400">回款</div>
                                <div className="mt-0.5 font-semibold text-slate-800">{fmtWan(row.collectedAmount)}</div>
                              </div>
                              <div>
                                <div className="font-sans text-[10.5px] text-slate-400">净毛利</div>
                                <div className="mt-0.5 font-semibold text-[#0F8A5F]">{fmtWan(row.realizedNetProfit)}</div>
                              </div>
                              <div className="text-right">
                                <div className="font-sans text-[10.5px] text-slate-400">应发提成</div>
                                <button
                                  type="button"
                                  onClick={() => setDrillCommission(row)}
                                  className="mt-0.5 font-bold text-[#1D46B8] underline"
                                >
                                  {fmtMoney(row.commissionAmount)}
                                </button>
                              </div>
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setDrillCommission(row)}
                                className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
                              >
                                查看明细
                              </button>
                              {!isLocked && (
                                <button
                                  type="button"
                                  disabled={syncingCommissionId === row.id}
                                  onClick={() => void handleSyncPayroll(row)}
                                  className="oa-btn-brand h-8 px-3 text-xs active:scale-[0.98]"
                                >
                                  {syncingCommissionId === row.id ? '同步中...' : '锁单同步'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </DataTableCard>
            )}
          </div>
        </motion.div>
      </AnimatePresence>

      {/* 隐藏数电发票文件输入框 */}
      <input aria-label="上传数电发票"
        ref={einvoiceInputRef}
        type="file"
        accept=".pdf,.xml"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleEinvoiceFile(f);
          e.target.value = '';
        }}
      />

      {/* ================= MODAL: 登记/批量导入公户水单 ================= */}
      <Modal
        open={createReceiptOpen}
        onClose={() => !savingReceipt && setCreateReceiptOpen(false)}
        title="登记 / 导入公户水单"
        icon={<Banknote className="h-4 w-4" />}
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button
              type="button"
              disabled={savingReceipt}
              onClick={() => setCreateReceiptOpen(false)}
              className="oa-btn-ghost h-8 text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={savingReceipt}
              onClick={() => void handleSaveReceipt()}
              className="oa-btn-brand h-8 text-xs"
            >
              {savingReceipt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              <span>
                {createReceiptMode === 'single'
                  ? '确认入池'
                  : `批量入池 (${parsedBatchReceipts.length} 笔)`}
              </span>
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <SegmentedTabs
            layoutId="bank-create-mode"
            value={createReceiptMode}
            onChange={(v) => setCreateReceiptMode(v as 'single' | 'batch')}
            options={[
              { value: 'single', label: '单笔登记' },
              { value: 'batch', label: '网银流水批量粘贴' },
            ]}
          />

          {createReceiptMode === 'single' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-600">银行流水号</label>
                <Input aria-label="银行流水号"
                  value={receiptForm.bankFlowNo}
                  onChange={(e) => setReceiptForm((p) => ({ ...p, bankFlowNo: e.target.value }))}
                  placeholder="留空自动生成"
                  className="font-mono"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">交易日期 *</label>
                <input aria-label="交易日期"
                  type="date"
                  value={receiptForm.tradeDate}
                  onChange={(e) => setReceiptForm((p) => ({ ...p, tradeDate: e.target.value }))}
                  className="oa-input tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-600">付款方户名 *</label>
                <Input aria-label="付款方户名"
                  value={receiptForm.payerName}
                  onChange={(e) => setReceiptForm((p) => ({ ...p, payerName: e.target.value }))}
                  placeholder="如：深圳华强智造集团有限公司"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">收款账户</label>
                <Input aria-label="收款账户"
                  value={receiptForm.bankAccountName}
                  onChange={(e) =>
                    setReceiptForm((p) => ({ ...p, bankAccountName: e.target.value }))
                  }
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">到账金额 (元) *</label>
                <InputNumber aria-label="到账金额（元）"
                  min={0.01}
                  precision={2}
                  prefix="¥"
                  className="w-full tabular-nums"
                  value={receiptForm.totalAmount || undefined}
                  onChange={(v) => setReceiptForm((p) => ({ ...p, totalAmount: Number(v || 0) }))}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-600">银行摘要</label>
                <Input aria-label="银行摘要"
                  value={receiptForm.summary}
                  onChange={(e) => setReceiptForm((p) => ({ ...p, summary: e.target.value }))}
                  placeholder="如：设备采购首付款"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="text-[11.5px] text-slate-500">
                每行一条，用逗号或 Tab 分隔：流水号, 付款方户名, 金额, 交易日期(YYYY-MM-DD), 摘要
              </div>
              <Input.TextArea aria-label="网银流水批量粘贴"
                rows={5}
                value={batchRawText}
                onChange={(e) => setBatchRawText(e.target.value)}
                placeholder={'CMB202612260001,深圳华强智造集团有限公司,260000,2026-12-26,设备验收款\nICBC202612260002,深圳迈瑞生物医疗电子股份有限公司,180000,2026-12-26,维保款'}
                className="font-mono text-xs"
              />
              {parsedBatchReceipts.length > 0 && (
                <div className="rounded-lg border border-[#C7D8FE] bg-[#F5F8FF] px-3 py-2 text-[11.5px] text-[#1D46B8]">
                  已识别 <strong>{parsedBatchReceipts.length}</strong> 笔，合计{' '}
                  <strong className="font-mono tabular-nums">
                    {fmtMoney(parsedBatchReceipts.reduce((s, r) => s + r.totalAmount, 0))}
                  </strong>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* ================= MODAL: 一拆多水单认领 ================= */}
      <Modal
        open={Boolean(allocTarget)}
        onClose={() => !allocSubmitting && setAllocTarget(null)}
        title="水单拆分认领核销"
        subtitle={allocTarget ? `${allocTarget.bankFlowNo} · ${allocTarget.payerName}` : undefined}
        icon={<Layers className="h-4 w-4" />}
        maxWidthClass="max-w-2xl"
        footerLeft={
          allocTarget ? (
            <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
              <span>
                本次拆分{' '}
                <strong className={allocExceeds ? 'text-[#DC2626]' : 'text-[#1D46B8]'}>
                  {fmtMoney(allocSum)}
                </strong>
              </span>
              <span>
                剩余可配{' '}
                <strong className={allocRemainingAfter === 0 ? 'text-[#0F8A5F]' : 'text-slate-800'}>
                  {fmtMoney(Math.max(0, allocRemainingAfter))}
                </strong>
              </span>
              {allocExceeds && (
                <span className="inline-flex items-center gap-1 font-sans font-semibold text-[#DC2626]">
                  <AlertTriangle className="h-3 w-3" />
                  超出余额 {fmtMoney(Math.abs(allocRemainingAfter))}
                </span>
              )}
              {!allocExceeds && allocHasDuplicate && (
                <span className="font-sans font-semibold text-[#D97706]">存在重复合同</span>
              )}
            </div>
          ) : null
        }
        footer={
          <>
            <button
              type="button"
              disabled={allocSubmitting}
              onClick={() => setAllocTarget(null)}
              className="oa-btn-ghost h-8 text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={allocSubmitting || allocExceeds || allocHasDuplicate || allocSum <= 0}
              onClick={() => void handleConfirmAllocate()}
              className="oa-btn-brand h-8 text-xs active:scale-[0.98] disabled:opacity-45"
            >
              {allocSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              <span>{allocSubmitting ? '核销中...' : '确认拆分核销'}</span>
            </button>
          </>
        }
      >
        {allocTarget && (
          <div className="space-y-4 text-xs">
            {/* 顶部金额概览 + 实时动态分配进度条 */}
            <div className="space-y-2.5 border-b border-[#EDF2F7] pb-3.5">
              <div className="grid grid-cols-2 gap-3 break-all sm:grid-cols-3 font-mono tabular-nums">
                <div>
                  <div className="font-sans text-[11px] text-slate-400">水单总额</div>
                  <div className="mt-0.5 text-sm font-semibold text-slate-900">
                    {fmtMoney(allocTarget.totalAmount)}
                  </div>
                </div>
                <div>
                  <div className="font-sans text-[11px] text-slate-400">历史已核销</div>
                  <div className="mt-0.5 text-sm font-semibold text-[#0F8A5F]">
                    {fmtMoney(allocTarget.allocatedAmount)}
                  </div>
                </div>
                <div className="col-span-2 sm:col-span-1 sm:text-right">
                  <div className="font-sans text-[11px] text-slate-400">本次可分配余额</div>
                  <div className="mt-0.5 text-sm font-bold text-[#1D46B8]">
                    {fmtMoney(allocTarget.remainingAmount)}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className={allocExceeds ? 'font-semibold text-[#DC2626]' : 'text-slate-500'}>
                    {allocExceeds
                      ? `已超出可分配余额 ${fmtMoney(Math.abs(allocRemainingAfter))}`
                      : allocRemainingAfter === 0 && allocSum > 0
                      ? '已全额分配完毕'
                      : `已分配 ${allocPct}%`}
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-700">
                    {fmtMoney(allocSum)} / {fmtMoney(allocTarget.remainingAmount)}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                  <motion.div
                    initial={false}
                    animate={{ width: `${allocExceeds ? 100 : allocPct}%` }}
                    transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full rounded-full ${
                      allocExceeds
                        ? 'bg-[#DC2626]'
                        : allocRemainingAfter === 0 && allocSum > 0
                        ? 'bg-[#0F8A5F]'
                        : 'bg-[#2356D8]'
                    }`}
                  />
                </div>
              </div>
            </div>

            {/* 拆分合同明细行（单层分割线，无卡片套卡片） */}
            <div className="divide-y divide-[#EDF2F7]">
              <AnimatePresence initial={false}>
                {allocRows.map((row, idx) => (
                  <motion.div
                    key={row.uid}
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="grid grid-cols-1 gap-2.5 py-3 first:pt-0 sm:grid-cols-12"
                  >
                    <div className="sm:col-span-6">
                      <label className="mb-1 block text-[11px] font-medium text-slate-500">
                        拆分合同 #{idx + 1}
                      </label>
                      <Select
                        aria-label={`第 ${idx + 1} 行销售合同`}
                        disabled={allocSubmitting}
                        showSearch
                        optionFilterProp="label"
                        className="w-full"
                        placeholder="选择待核销销售合同"
                        value={row.contractId || undefined}
                        onChange={(val) =>
                          setAllocRows((prev) =>
                            prev.map((item) =>
                              item.uid === row.uid ? { ...item, contractId: val } : item
                            )
                          )
                        }
                        options={contracts.map((c) => ({
                          value: c.id,
                          label: `${c.contractNo} · ${c.customerName}（未收 ${fmtMoney(c.unpaidAmount)}）`,
                        }))}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-500">核销金额</label>
                        {allocRemainingAfter > 0 && (
                          <button
                            type="button"
                            disabled={allocSubmitting}
                            onClick={() => handleFillRowRemain(row.uid)}
                            className="text-[10.5px] font-medium text-[#2356D8] hover:underline"
                          >
                            填满余款
                          </button>
                        )}
                      </div>
                      <InputNumber
                        aria-label={`第 ${idx + 1} 行核销金额`}
                        disabled={allocSubmitting}
                        min={0.01}
                        precision={2}
                        prefix="¥"
                        status={allocExceeds ? 'error' : undefined}
                        className="w-full tabular-nums"
                        value={row.amount || undefined}
                        onChange={(val) =>
                          setAllocRows((prev) =>
                            prev.map((item) =>
                              item.uid === row.uid ? { ...item, amount: Number(val || 0) } : item
                            )
                          )
                        }
                      />
                    </div>
                    <div className="flex items-end gap-1.5 sm:col-span-3">
                      <div className="min-w-0 flex-1">
                        <label className="mb-1 block text-[11px] font-medium text-slate-500">
                          备注
                        </label>
                        <Input
                          aria-label={`第 ${idx + 1} 行备注`}
                          disabled={allocSubmitting}
                          value={row.remark}
                          onChange={(e) =>
                            setAllocRows((prev) =>
                              prev.map((item) =>
                                item.uid === row.uid ? { ...item, remark: e.target.value } : item
                              )
                            )
                          }
                          placeholder="期次 / 说明"
                        />
                      </div>
                      {allocRows.length > 1 && (
                        <button
                          type="button"
                          disabled={allocSubmitting}
                          onClick={() =>
                            setAllocRows((prev) => prev.filter((item) => item.uid !== row.uid))
                          }
                          className="mb-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                          aria-label={`移除第 ${idx + 1} 个合同`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={allocSubmitting}
                onClick={() => {
                  const remain = Math.max(0, Number((allocTarget.remainingAmount - allocSum).toFixed(2)));
                  setAllocRows((prev) => [
                    ...prev,
                    { uid: `arow-${Date.now()}`, contractId: '', amount: remain, remark: '' },
                  ]);
                }}
                className="oa-btn-subtle h-8 flex-1 justify-center text-xs active:scale-[0.98]"
              >
                <Plus className="h-3.5 w-3.5 text-[#2356D8]" />
                <span>添加拆分合同行</span>
              </button>
              {allocRows.length > 1 && (
                <button
                  type="button"
                  disabled={allocSubmitting}
                  onClick={handleEvenSplitAlloc}
                  className="oa-btn-ghost h-8 shrink-0 px-3 text-xs active:scale-[0.98]"
                >
                  <Equal className="h-3.5 w-3.5 text-[#2356D8]" />
                  <span>一键平摊</span>
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* ================= MODAL: 数电发票识别与入账 ================= */}
      <Modal
        open={einvoiceOpen}
        onClose={() => !postingInvoice && setEinvoiceOpen(false)}
        title="识别数电发票（PDF / XML）"
        icon={<ReceiptText className="h-4 w-4" />}
        maxWidthClass="max-w-xl"
        footerLeft={
          parsedInvoice ? (
            einvoiceTotalDelta === 0 ? (
              <span className="inline-flex items-center gap-1 font-medium text-[#0F8A5F]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                价税核验一致
              </span>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setParsedInvoice((p) =>
                    p
                      ? {
                          ...p,
                          totalAmount: Number((p.amountExclTax + p.taxAmount).toFixed(2)),
                        }
                      : p
                  )
                }
                className="inline-flex items-center gap-1 font-medium text-[#D97706] hover:underline"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                价税差 {fmtMoney(Math.abs(einvoiceTotalDelta))}，点此校准
              </button>
            )
          ) : null
        }
        footer={
          <>
            <button
              type="button"
              disabled={postingInvoice}
              onClick={() => setEinvoiceOpen(false)}
              className="oa-btn-ghost h-8 text-xs"
            >
              关闭
            </button>
            <button
              type="button"
              disabled={!parsedInvoice || einvoiceParsing || postingInvoice}
              onClick={handleSaveParsedInvoice}
              className="oa-btn-brand h-8 text-xs active:scale-[0.98] disabled:opacity-45"
            >
              {postingInvoice ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              <span>{postingInvoice ? '登记中...' : '计入发票台账'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div
            role="button"
            aria-busy={einvoiceParsing}
            aria-disabled={einvoiceParsing || postingInvoice}
            tabIndex={0}
            onKeyDown={(e) => {
              if (einvoiceParsing || postingInvoice) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                einvoiceInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setEinvoiceDragging(true);
            }}
            onDragLeave={() => setEinvoiceDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setEinvoiceDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleEinvoiceFile(f);
            }}
            onClick={() => !einvoiceParsing && !postingInvoice && einvoiceInputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-5 text-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 ${
              einvoiceDragging
                ? 'border-[#2356D8] bg-[#EEF3FF] shadow-[0_0_0_3px_rgba(35,86,216,0.10)]'
                : parsedInvoice
                ? 'border-emerald-300 bg-emerald-50/40 hover:border-[#2356D8] hover:bg-[#F5F8FF]'
                : 'border-[#CBD5E1] bg-[#FAFBFD] hover:border-[#2356D8] hover:bg-[#F5F8FF]'
            }`}
          >
            {einvoiceParsing ? (
              <Loader2 className="h-5 w-5 animate-spin text-[#2356D8]" />
            ) : parsedInvoice ? (
              <FileCheck2 className="h-5 w-5 text-[#0F8A5F]" />
            ) : (
              <UploadCloud className="h-5 w-5 text-[#2356D8]" />
            )}
            <div className="max-w-full break-all font-semibold text-slate-800">
              {einvoiceParsing
                ? '正在识别发票'
                : einvoiceFileName
                ? `${einvoiceFileName}（点击重新上传）`
                : '拖拽数电发票 .pdf / .xml 到此，或点击上传'}
            </div>
          </div>

          <AnimatePresence>
            {parsedInvoice && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                className="grid grid-cols-1 gap-3 border-t border-[#EDF2F7] pt-3.5 sm:grid-cols-2"
              >
                <div>
                  <label className="mb-1 block font-medium text-slate-600">台账方向</label>
                  <Select aria-label="台账方向"
                    className="w-full"
                    value={einvoiceDirection}
                    onChange={(v) => setEinvoiceDirection(v)}
                    options={[
                      { value: 'sales', label: '销项发票' },
                      { value: 'purchase', label: '进项发票' },
                    ]}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">
                    关联合同号 {API_MODE === 'remote' ? '*' : ''}
                  </label>
                  <Input aria-label="关联合同号"
                    value={einvoiceContractNo}
                    onChange={(e) => setEinvoiceContractNo(e.target.value)}
                    placeholder={API_MODE === 'remote' ? '请输入完整合同号' : '选填'}
                    className="font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">发票号码 *</label>
                  <Input aria-label="发票号码"
                    value={parsedInvoice.invoiceNo}
                    onChange={(e) =>
                      setParsedInvoice((p) => (p ? { ...p, invoiceNo: e.target.value } : p))
                    }
                    className="font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">开票日期</label>
                  <input aria-label="开票日期"
                    type="date"
                    value={parsedInvoice.issueDate}
                    onChange={(e) =>
                      setParsedInvoice((p) => (p ? { ...p, issueDate: e.target.value } : p))
                    }
                    className="oa-input tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">购方名称</label>
                  <Input aria-label="购方名称"
                    value={parsedInvoice.buyerName}
                    onChange={(e) =>
                      setParsedInvoice((p) => (p ? { ...p, buyerName: e.target.value } : p))
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">销方名称</label>
                  <Input aria-label="销方名称"
                    value={parsedInvoice.sellerName}
                    onChange={(e) =>
                      setParsedInvoice((p) => (p ? { ...p, sellerName: e.target.value } : p))
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">购方税号</label>
                  <Input aria-label="购方税号"
                    value={parsedInvoice.buyerTaxNo}
                    onChange={(e) =>
                      setParsedInvoice((p) => (p ? { ...p, buyerTaxNo: e.target.value } : p))
                    }
                    className="font-mono"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">税率 (%)</label>
                  <InputNumber aria-label="税率（%）"
                    min={0}
                    max={30}
                    className="w-full tabular-nums"
                    value={parsedInvoice.taxRate}
                    onChange={(v) =>
                      setParsedInvoice((p) => (p ? { ...p, taxRate: Number(v || 0) } : p))
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">不含税金额</label>
                  <InputNumber aria-label="不含税金额"
                    min={0}
                    precision={2}
                    prefix="¥"
                    className="w-full tabular-nums"
                    value={parsedInvoice.amountExclTax}
                    onChange={(v) =>
                      setParsedInvoice((p) => (p ? { ...p, amountExclTax: Number(v || 0) } : p))
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-600">税额</label>
                  <InputNumber aria-label="税额"
                    min={0}
                    precision={2}
                    prefix="¥"
                    className="w-full tabular-nums"
                    value={parsedInvoice.taxAmount}
                    onChange={(v) =>
                      setParsedInvoice((p) => (p ? { ...p, taxAmount: Number(v || 0) } : p))
                    }
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block font-medium text-slate-600">价税合计</label>
                  <InputNumber aria-label="价税合计"
                    min={0}
                    precision={2}
                    prefix="¥"
                    status={einvoiceTotalDelta !== 0 ? 'warning' : undefined}
                    className="w-full font-semibold tabular-nums"
                    value={parsedInvoice.totalAmount}
                    onChange={(v) =>
                      setParsedInvoice((p) => (p ? { ...p, totalAmount: Number(v || 0) } : p))
                    }
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Modal>

      {/* ================= DRAWER: 水单核销明细 ================= */}
      <Drawer
        open={Boolean(historyReceipt)}
        onClose={() => setHistoryReceipt(null)}
        title={historyReceipt ? `水单核销明细 · ${historyReceipt.bankFlowNo}` : ''}
        subtitle={historyReceipt?.payerName}
        tone="brand"
        widthClass="max-w-lg"
      >
        {historyReceipt && (
          <div className="space-y-4">
            <DrawerKvGrid
              cols={3}
              items={[
                { label: '到账金额', value: <span className="font-mono tabular-nums">{fmtMoney(historyReceipt.totalAmount)}</span> },
                { label: '已核销', value: <span className="font-mono tabular-nums text-[#0F8A5F]">{fmtMoney(historyReceipt.allocatedAmount)}</span> },
                { label: '剩余余额', value: <span className="font-mono tabular-nums text-[#1D46B8]">{fmtMoney(historyReceipt.remainingAmount)}</span> },
              ]}
            />
            <DrawerSection title="合同拆分记录" icon={<Layers className="h-3.5 w-3.5" />} noPadding>
              <div className="divide-y divide-[#EDF2F7]">
                {historyReceipt.allocations.length === 0 && <div className="px-4 py-8 text-center text-xs text-slate-500">暂无拆分记录</div>}
                {historyReceipt.allocations.map((al) => (
                  <div key={al.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs">
                    <div className="min-w-0">
                      <div className="break-all font-mono font-semibold text-[#1D46B8]">{al.contractNo}</div>
                      <div className="break-words text-slate-600">{al.customerName}</div>
                      <div className="text-[11px] text-slate-400">
                        {al.allocatedAt} {al.remark ? `· ${al.remark}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono font-bold tabular-nums text-slate-900">
                      {fmtMoney(al.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </DrawerSection>
          </div>
        )}
      </Drawer>

      {/* ================= DRAWER: 提成单据穿透与锁单同步 ================= */}
      <Drawer
        open={Boolean(drillCommission)}
        onClose={() => setDrillCommission(null)}
        title={drillCommission ? `${drillCommission.employeeName} · 提成单据穿透` : ''}
        subtitle={
          drillCommission
            ? `${drillCommission.periodMonth} · ${drillCommission.roleTrack}`
            : undefined
        }
        badge={
          drillCommission ? (
            <StatusBadge
              value={
                drillCommission.status === 'synced' || drillCommission.status === 'locked'
                  ? '已同步'
                  : '草稿'
              }
            />
          ) : null
        }
        tone="emerald"
        widthClass="max-w-3xl"
        footer={
          drillCommission ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-500">
                {drillCommission.lockedAt
                  ? `已由 ${drillCommission.lockedBy || '财务'} 于 ${drillCommission.lockedAt} 锁单同步工资条`
                  : '核对回款、成本与报销扣减无误后可锁单同步'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrillCommission(null)}
                  className="oa-btn-ghost h-8 text-xs"
                >
                  关闭
                </button>
                {drillCommission.status !== 'synced' && drillCommission.status !== 'locked' && (
                  <button
                    type="button"
                    disabled={syncingCommissionId === drillCommission.id}
                    onClick={() => void handleSyncPayroll(drillCommission)}
                    className="oa-btn-brand h-8 text-xs"
                  >
                    {syncingCommissionId === drillCommission.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Lock className="h-3.5 w-3.5" />
                    )}
                    <span>财务锁单并同步工资条</span>
                  </button>
                )}
              </div>
            </div>
          ) : null
        }
      >
        {drillCommission && (
          <div className="space-y-4">
            {(drillCommission.status === 'synced' || drillCommission.status === 'locked') && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs font-medium text-[#0F8A5F]"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  {drillCommission.lockedAt
                    ? `已于 ${drillCommission.lockedAt} 由 ${drillCommission.lockedBy || '财务'} 锁单并同步至 ${drillCommission.periodMonth} 工资条`
                    : `已锁单并同步至 ${drillCommission.periodMonth} 工资条`}
                </span>
              </motion.div>
            )}

            <DrawerKvGrid
              cols={4}
              items={[
                {
                  label: '有效回款总额',
                  value: (
                    <span className="font-mono tabular-nums">
                      {fmtMoney(drillCommission.collectedAmount)}
                    </span>
                  ),
                },
                {
                  label: '扣减后净毛利',
                  value: (
                    <span className="font-mono tabular-nums text-[#0F8A5F]">
                      {fmtMoney(drillCommission.realizedNetProfit)}
                    </span>
                  ),
                },
                {
                  label: '适用提成比例',
                  value: (
                    <span className="font-mono tabular-nums">
                      {(drillCommission.commissionRate * 100).toFixed(1)}%
                    </span>
                  ),
                },
                {
                  label: '应发提成额',
                  value: (
                    <span className="font-mono text-sm font-bold tabular-nums text-[#1D46B8]">
                      {fmtMoney(drillCommission.commissionAmount)}
                    </span>
                  ),
                },
              ]}
            />

            <DrawerSection
              title="回款 · 成本 · 报销扣减明细"
              icon={<Calculator className="h-3.5 w-3.5" />}
              tone="brand"
              badge={
                <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                  {drillCommission.evidence.length} 笔
                </span>
              }
              noPadding
            >
              {drillCommission.evidence.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-400">暂无核算明细</div>
              ) : (
                <>
                  <div role="region" aria-label="提成核算依据" tabIndex={0} className="hidden overflow-x-auto focus-visible:outline-[#2356D8] md:block">
                    <table className="oa-table min-w-[680px] text-xs">
                      <thead>
                        <tr>
                          <th className="py-2.5 pl-4 pr-2">水单 / 合同</th>
                          <th className="px-2 py-2.5">客户</th>
                          <th className="px-2 py-2.5 text-right">实收回款</th>
                          <th className="px-2 py-2.5 text-right">采购成本</th>
                          <th className="px-2 py-2.5 text-right">报销扣减</th>
                          <th className="px-2 py-2.5 text-right">账龄系数</th>
                          <th className="px-2 py-2.5 text-right">有效净毛利</th>
                          <th className="py-2.5 pl-2 pr-4 text-right">提成额</th>
                        </tr>
                      </thead>
                      <tbody>
                        {drillCommission.evidence.map((ev, i) => (
                          <tr key={`${ev.receiptFlowNo}-${i}`} className="oa-row">
                            <td className="whitespace-nowrap py-2.5 pl-4 pr-2">
                              <div className="font-mono text-[11px] font-semibold text-[#1D46B8]">
                                {ev.contractNo}
                              </div>
                              <div className="font-mono text-[10.5px] text-slate-400">
                                {ev.receiptFlowNo} · {ev.collectedDate}
                              </div>
                            </td>
                            <td className="max-w-[150px] truncate px-2 py-2.5 text-slate-700">
                              {ev.customerName}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono tabular-nums text-slate-900">
                              {fmtMoney(ev.collectedAmount)}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono tabular-nums text-slate-600">
                              -{fmtMoney(ev.purchaseCost)}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono tabular-nums text-[#B45309]">
                              -{fmtMoney(ev.expenseDeduction)}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono tabular-nums">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                                  ev.agingFactor >= 1
                                    ? 'bg-emerald-50 text-[#0F8A5F]'
                                    : 'bg-amber-50 text-[#B45309]'
                                }`}
                              >
                                {ev.agingFactor.toFixed(2)}x
                              </span>
                            </td>
                            <td className="whitespace-nowrap px-2 py-2.5 text-right font-mono font-semibold tabular-nums text-[#0F8A5F]">
                              {fmtMoney(ev.netProfit)}
                            </td>
                            <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right font-mono font-bold tabular-nums text-[#1D46B8]">
                              {fmtMoney(ev.commissionAmount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* 手机端提成明细卡片流 */}
                  <div className="divide-y divide-[#EDF2F7] md:hidden">
                    {drillCommission.evidence.map((ev, i) => (
                      <div key={`m-${ev.receiptFlowNo}-${i}`} className="space-y-2 p-3.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold text-slate-900">{ev.customerName}</div>
                            <div className="mt-0.5 truncate font-mono text-[10.5px] tabular-nums text-slate-400">
                              {ev.contractNo} · {ev.collectedDate}
                            </div>
                          </div>
                          <span className="shrink-0 font-mono font-bold tabular-nums text-[#1D46B8]">
                            {fmtMoney(ev.commissionAmount)}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-[#EDF2F7] pt-2 font-mono text-[11px] tabular-nums">
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-400">实收回款</span>
                            <span className="text-slate-800">{fmtMoney(ev.collectedAmount)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-400">采购成本</span>
                            <span className="text-slate-600">-{fmtMoney(ev.purchaseCost)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-400">报销扣减</span>
                            <span className="text-[#B45309]">-{fmtMoney(ev.expenseDeduction)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="font-sans text-slate-400">有效净毛利</span>
                            <span className="font-semibold text-[#0F8A5F]">{fmtMoney(ev.netProfit)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </DrawerSection>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
