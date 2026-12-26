import { VerificationHistory } from '@/components/commerce/VerificationHistory';
import { ContractApprovalModal } from '@/components/commerce/ContractApprovalModal';
import { purchaseApproved, type SalesContractFulfillmentAggregate, generateIdempotencyKey, registerReturn } from '@/services/api/commerce.api';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  Lock,
  PackageCheck,
  PackageMinus,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { Drawer, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { RingGauge } from '@/components/ui/DataVizKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import {
  AmountCell,
  CodeChip,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import {
  computeWarrantyEndDate,
  createInboundOrder,
  createInvoice,
  createOutboundWithSn,
  createPaymentVerification,
  formatContractDate,
  getSalesContractFulfillment,
  listPurchaseOrders,
  maskMoneyText,
  parseSnCodes,
  validateInvoiceAmount,
  validatePaymentAmount,
  type NormalizedPurchaseOrderRow,
} from '@/services/api/commerce.api';
import { API_MODE } from '@/services/http';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { ContractExecRecord, HubRow } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const PURCHASE_STAGES = ['草稿', '审批中', '待入库', '待出库', '已出库', '已完成'] as const;
const WAREHOUSE_OPTIONS = ['深圳总部主仓', '华东分仓', '项目直发仓'] as const;
const WARRANTY_YEAR_OPTIONS = [1, 2, 3, 5] as const;

function safePurchaseOwner(name?: string): string {
  const trimmed = (name || '').trim();
  if (trimmed && trimmed !== '未知' && trimmed !== '未分配') return trimmed;
  return '未分配';
}

function mergePurchaseExecRecords(
  localList: ContractExecRecord[],
  remoteList: ContractExecRecord[]
): ContractExecRecord[] {
  if (remoteList.length === 0) return localList;
  const seen = new Set<string>();
  const merged: ContractExecRecord[] = [];
  for (const item of [...localList, ...remoteList]) {
    const key = item.id || item.code;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

function getInboundSummary(row: HubRow) {
  const ext = row as NormalizedPurchaseOrderRow;
  const localBatches = (row.contractExecRecords || []).filter((e) => e.kind === 'inbound');
  const localSnTotal = localBatches.reduce((s, b) => s + (b.snCodes?.length || 0), 0);
  const batchCount = Math.max(localBatches.length, ext.inboundBatches || 0);
  const snTotal = Math.max(localSnTotal, ext.inboundSnCount || 0);
  const status = (row.status || '').trim();
  const statusImpliesDone =
    status === '已入库' || status === '待出库' || status === '已出库' || status === '已完成';
  const statusImpliesPartial = status === '部分入库';

  if (
    statusImpliesDone ||
    ext.inboundStatus === '已入库' ||
    (ext.inboundProgress ?? 0) >= 100
  ) {
    return {
      batchCount,
      snTotal,
      done: true,
      partial: false,
      label: batchCount > 0 ? `已入库 ${batchCount} 批` : '已全部入库',
      pct: 100,
    };
  }
  if (
    statusImpliesPartial ||
    ext.inboundStatus === '部分入库' ||
    batchCount > 0 ||
    (ext.inboundProgress ?? 0) > 0
  ) {
    const pct = Math.max(ext.inboundProgress || 0, Math.min(90, 50 + batchCount * 20));
    return {
      batchCount,
      snTotal,
      done: false,
      partial: true,
      label: batchCount > 0 ? `部分入库 ${batchCount} 批` : '部分入库',
      pct,
    };
  }
  return {
    batchCount: 0,
    snTotal: 0,
    done: false,
    partial: false,
    label: '待到货',
    pct: 0,
  };
}

function getStageIndex(row: HubRow): number {
  const status = (row.status || '').trim();
  switch (status) {
    case '草稿':
      return 0;
    case '已驳回':
    case '已撤回':
    case '待审批':
    case '审批中':
      return 1;
    case '待入库':
    case '部分入库':
      return 2;
    case '已入库':
    case '待出库':
      return 3;
    case '已出库':
      return 4;
    case '已完成':
      return 5;
    case '进行中': {
      const inbound = getInboundSummary(row);
      if (inbound.done) return 3;
      if ((row.progress || 0) >= 75) return 4;
      return 2;
    }
    default:
      return 2;
  }
}

type PurchaseTab = 'main' | 'payment' | 'invoice' | 'inbound' | 'outbound' | 'return';

const ALL_PURCHASE_TABS: { id: PurchaseTab; label: string; requireFinance?: boolean }[] = [
  { id: 'main', label: '主信息' },
  { id: 'payment', label: '付款核销', requireFinance: true },
  { id: 'invoice', label: '进项开票', requireFinance: true },
  { id: 'inbound', label: '入库单' },
  { id: 'outbound', label: '出库单' },
  { id: 'return', label: '采购退还' },
];

export const PurchaseContractBoardPage: React.FC<{
  financeTab?: 'payment' | 'invoice';
  onSwitchInvoice?: () => void;
}> = ({ financeTab, onSwitchInvoice }) => {
  const action = financeTab === 'invoice' ? '进项开票' : financeTab ? '付款核销' : '履约';
  const [loadError, setLoadError] = useState('');
  const {
    user,
    getVisibleHubRows,
    openStartWorkflow,
    updateHubRow,
    recordPurchasePayment,
    addContractExecRecord,
    addCustomerAsset,
    syncContractToErp,
    isFeatureEnabled,
    hasPermission,
    pushToast,
  } = useOAStore();

  const storePurchases = useMemo(
    () => getVisibleHubRows('purchaseContracts'),
    [getVisibleHubRows]
  );
  const salesContracts = useMemo(
    () => getVisibleHubRows('salesContracts'),
    [getVisibleHubRows]
  );
  const [remotePurchases, setRemotePurchases] = useState<HubRow[] | null>(null);
  const [approval, setApproval] = useState<{ purchase: boolean; sale?: HubRow } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [fulfillment, setFulfillment] = useState<SalesContractFulfillmentAggregate | null>(null);
  const purchases = API_MODE === 'remote' ? remotePurchases ?? [] : storePurchases;

  // 使用 ref 持有非原始类型降级数据，避免 useEffect 触发重复请求
  const storePurchasesRef = useRef(storePurchases);
  storePurchasesRef.current = storePurchases;
  const currentUserId = user?.id ?? '';

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    setLoadError('');
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await listPurchaseOrders({ pageSize: 200, allPages: true }, storePurchasesRef.current, controller.signal);
        if (!controller.signal.aborted && res.source === 'remote') {
          setRemotePurchases(res.data.items);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setRemotePurchases([]);
          setLoadError(error instanceof Error && error.message.includes('403')
            ? '当前账号无法查看该台账' : '采购合同加载失败');
        }
      }
    })();
    return () => controller.abort();
  }, [currentUserId, reloadSeq]);

  const canUnmaskAmount = hasPermission('field:unmaskAmount') &&
    (API_MODE !== 'remote' || purchases.every(row => row.amount != null && row.receivedAmount != null && row.invoiceAmount != null));
  const financeEnabled = isFeatureEnabled('commerce.finance');
  const erpEnabled = isFeatureEnabled('integration.erpFinance');

  const visibleTabs = useMemo(
    () => ALL_PURCHASE_TABS.filter((t) => !t.requireFinance || financeEnabled),
    [financeEnabled]
  );

  const [statusFilter, setStatusFilter] = useState('全部');
  const [brandFilter, setBrandFilter] = useState('全部');
  const [keyword, setKeyword] = useState('');
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<PurchaseTab>('main');

  // 付款核销表单
  const [payAmount, setPayAmount] = useState('');
  const [payBankNo, setPayBankNo] = useState('');
  const [payRemark, setPayRemark] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  // 进项开票表单
  const [invAmount, setInvAmount] = useState('');
  const [invCode, setInvCode] = useState('');
  const [invTaxRate, setInvTaxRate] = useState('13');
  const [invRemark, setInvRemark] = useState('');

  // 入库单表单
  const [warehouse, setWarehouse] = useState<string>(WAREHOUSE_OPTIONS[0]);
  const [snInput, setSnInput] = useState('');
  const [inboundWarrantyYears, setInboundWarrantyYears] = useState<number>(3);
  const [inboundRemark, setInboundRemark] = useState('');

  // 出库 / 退还表单
  const [outSnInput, setOutSnInput] = useState('');
  const [outWarrantyYears, setOutWarrantyYears] = useState<number>(3);
  const [outRemark, setOutRemark] = useState('');
  const [returnAmount, setReturnAmount] = useState('');
  const [returnRemark, setReturnRemark] = useState('');

  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === detailTab)) {
      setDetailTab('main');
    }
  }, [visibleTabs, detailTab]);

  const brandOptions = useMemo(() => {
    const set = new Set<string>();
    purchases.forEach((p) => {
      if (p.brand) set.add(p.brand);
    });
    return Array.from(set);
  }, [purchases]);

  const statusOptions = useMemo(() => {
    const core = new Set(['待入库', '待出库', '已出库', '已完成']);
    const ordered = [
      '草稿',
      '待审批',
      '审批中',
      '待入库',
      '部分入库',
      '已入库',
      '待出库',
      '已出库',
      '进行中',
      '已完成',
      '已驳回',
      '已撤回',
      '已作废',
    ];
    const present = new Set(purchases.map((p) => p.status).filter(Boolean));
    return ['全部', ...ordered.filter((s) => core.has(s) || present.has(s))];
  }, [purchases]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = purchases.filter((row) => {
      if (statusFilter !== '全部' && row.status !== statusFilter) return false;
      if (brandFilter !== '全部' && (row.brand || '') !== brandFilter) return false;
      if (kw) {
        return (
          row.title.toLowerCase().includes(kw) ||
          row.customer.toLowerCase().includes(kw) ||
          row.code.toLowerCase().includes(kw) ||
          (row.brand || '').toLowerCase().includes(kw) ||
          (row.linkedContractCode || '').toLowerCase().includes(kw)
        );
      }
      return true;
    });
    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      const av = a[key as keyof HubRow];
      const bv = b[key as keyof HubRow];
      if (typeof av === 'number' || typeof bv === 'number') {
        return dir === 'asc'
          ? (Number(av) || 0) - (Number(bv) || 0)
          : (Number(bv) || 0) - (Number(av) || 0);
      }
      return dir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN')
        : String(bv ?? '').localeCompare(String(av ?? ''), 'zh-CN');
    });
  }, [purchases, statusFilter, brandFilter, keyword, sortState]);

  const metrics = useMemo(() => {
    const booked = API_MODE === 'remote' ? filtered.filter(purchaseApproved) : filtered;
    const totalAmt = booked.reduce((s, r) => s + (r.amount || 0), 0);
    const paidAmt = booked.reduce((s, r) => s + (r.receivedAmount ?? 0), 0);
    const invAmt = booked.reduce((s, r) => s + (r.invoiceAmount || 0), 0);
    const synced = filtered.filter((r) => r.erpSynced).length;
    const inboundDoneCount = filtered.filter((r) => getInboundSummary(r).done).length;
    const payRate = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0;
    const invRate = totalAmt > 0 ? Math.round((invAmt / totalAmt) * 100) : 0;
    const inboundRate = filtered.length > 0 ? Math.round((inboundDoneCount / filtered.length) * 100) : 0;
    return { bookedCount: booked.length, totalAmt, paidAmt, invAmt, synced, inboundDoneCount, payRate, invRate, inboundRate };
  }, [filtered]);

  const activeRow = useMemo(
    () => purchases.find((p) => p.id === activeId) || null,
    [purchases, activeId]
  );

  const activeRowContractId = (activeRow as NormalizedPurchaseOrderRow | null)?.contractId ?? '';

  useEffect(() => {
    if (API_MODE !== 'remote' || !activeId || !activeRowContractId) {
      setFulfillment(null);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await getSalesContractFulfillment(activeRowContractId, {}, controller.signal);
        if (!controller.signal.aborted && res.source === 'remote') {
          setFulfillment(res.data);
        }
      } catch {
        if (!controller.signal.aborted) {
          setFulfillment(null);
          pushToast('采购明细加载失败', 'error');
        }
      }
    })();
    return () => controller.abort();
  }, [activeRowContractId, activeId, reloadSeq]);

  const linkedSales = useMemo(
    () =>
      activeRow && API_MODE !== 'remote'
        ? salesContracts.find(
            (s) => s.code === activeRow.linkedContractCode || s.linkedPurchaseCode === activeRow.code
          ) || null
        : null,
    [activeRow, salesContracts]
  );

  const approved = API_MODE !== 'remote' || Boolean(activeRow && purchaseApproved(activeRow));
  const activePaid = activeRow ? activeRow.receivedAmount ?? 0 : 0;
  const activeUnpaid = activeRow ? Math.max(0, Number(((activeRow.amount || 0) - activePaid).toFixed(2))) : 0;
  const activeInvoiced = activeRow?.invoiceAmount || 0;
  const activeRemainInv = activeRow ? Math.max(0, Number(((activeRow.amount || 0) - activeInvoiced).toFixed(2))) : 0;
  const activeRecords = useMemo(() => {
    const records = fulfillment ? [
      ...fulfillment.inboundRecords,
      ...fulfillment.outboundRecords,
      ...(fulfillment.purchaseInvoiceRecords ?? []),
      ...fulfillment.returnRecords,
    ].filter(r => 'purchaseOrderId' in r && r.purchaseOrderId === activeId) : [];
    return mergePurchaseExecRecords(activeRow?.contractExecRecords || [], records);
  }, [activeRow?.contractExecRecords, fulfillment, activeId]);

  // 付款核销超额实时校验
  const verificationKey = useMemo(() => generateIdempotencyKey('verify'), [activeId, payAmount, payBankNo, payRemark]);
  const invoiceKey = useMemo(() => generateIdempotencyKey('invoice'), [activeId, invAmount, invCode, invTaxRate, invRemark]);
  const payValidation = useMemo(() => {
    if (!activeRow || payAmount.trim() === '') return null;
    return validatePaymentAmount(Number(payAmount), activeRow.amount || 0, activePaid);
  }, [activeRow, payAmount, activePaid]);

  // 进项开票超额实时校验
  const invValidation = useMemo(() => {
    if (!activeRow || invAmount.trim() === '') return null;
    return validateInvoiceAmount(Number(invAmount), activeRow.amount || 0, activeInvoiced);
  }, [activeRow, invAmount, activeInvoiced]);

  const launchPurchaseWorkflow = () => {
    if (API_MODE === 'remote') return setApproval({ purchase: true });
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_purchase_contract') || WORKFLOW_TEMPLATES[0];
    openStartWorkflow(tpl);
  };

  const openPurchaseDrawer = (row: HubRow) => {
    setFulfillment(null);
    setActiveId(row.id);
    setDetailTab(financeTab || 'main');
    setPayAmount('');
    setPayBankNo('');
    setPayRemark('');
    setInvAmount('');
    setInvTaxRate('13');
    setInvCode('');
    setInvRemark('');
    setSnInput('');
    setInboundRemark('');
    setOutSnInput('');
    setOutRemark('');
    setReturnAmount('');
    setReturnRemark('');
  };

  const handleSubmitPayment = async () => {
    if (!activeRow) return;
    if (!canUnmaskAmount) {
      pushToast('当前账号无供应商底价明文权限，无法登记付款金额', 'warning');
      return;
    }
    const amt = Number(payAmount);
    const check = validatePaymentAmount(amt, activeRow.amount || 0, activePaid);
    if (!check.ok) {
      pushToast(check.message || '付款金额校验未通过', 'warning');
      return;
    }
    setSubmittingPay(true);
    try {
      const remarkText = [payBankNo.trim(), payRemark.trim()].filter(Boolean).join(' · ');
      await createPaymentVerification({
        purchaseOrderId: activeRow.id,
        purchaseOrderCode: activeRow.code,
        supplierName: activeRow.customer,
        orderTotalAmount: activeRow.amount || 0,
        currentPaidAmount: activePaid,
        amount: amt,
        idempotencyKey: verificationKey,
        bankFlowNo: payBankNo.trim(),
        remark: payRemark.trim(),
        operator: user?.name,
      });
      const ok = API_MODE !== 'remote' && recordPurchasePayment(activeRow.id, amt, remarkText);
      if (ok || API_MODE === 'remote') {
        setPayAmount('');
        setPayBankNo('');
        setPayRemark('');
        if (API_MODE === 'remote') {
          pushToast('采购付款核销已登记', 'success');
          setReloadSeq((n) => n + 1);
        }
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '付款登记失败', 'warning');
    } finally {
      setSubmittingPay(false);
    }
  };

  const handleSubmitInputInvoice = async () => {
    if (!activeRow) return;
    if (!canUnmaskAmount) {
      pushToast('当前账号无供应商底价明文权限，无法登记进项票金额', 'warning');
      return;
    }
    const amt = Number(invAmount);
    const check = validateInvoiceAmount(amt, activeRow.amount || 0, activeInvoiced);
    if (!check.ok) {
      pushToast(check.message || '进项票金额校验未通过', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await createInvoice({
        idempotencyKey: invoiceKey,
        contractId: activeRow.id,
        hub: 'purchaseContracts',
        contractCode: activeRow.code,
        contractTotalAmount: activeRow.amount || 0,
        currentInvoicedAmount: activeInvoiced,
        amount: amt,
        invoiceNo: invCode.trim(),
        invoiceType: '进项专票 ' + invTaxRate + '%',
        taxRate: Number(invTaxRate),
        remark: invRemark.trim(),
        operator: user?.name,
      });
      if (API_MODE !== 'remote') addContractExecRecord('purchaseContracts', activeRow.id, {
        kind: 'invoice',
        code: res.data.record.code,
        date: res.data.record.date,
        amount: amt,
        remark: res.data.record.remark,
      });
      setInvAmount('');
      setInvCode('');
      setInvRemark('');
      if (API_MODE === 'remote') {
        pushToast('已登记', 'success');
        setReloadSeq((n) => n + 1);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '进项票登记失败', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitInbound = async () => {
    if (!activeRow) return;
    const codes = parseSnCodes(snInput);
    setSaving(true);
    try {
      const res = await createInboundOrder({
        contractId: activeRow.id,
        hub: 'purchaseContracts',
        contractCode: activeRow.linkedContractCode || activeRow.code,
        customerName: linkedSales?.customer || activeRow.customer,
        brand: activeRow.brand,
        productName: activeRow.title,
        warehouse,
        snCodes: codes,
        warrantyYears: inboundWarrantyYears,
        remark: inboundRemark,
        operator: user?.name,
      });
      if (API_MODE !== 'remote') addContractExecRecord('purchaseContracts', activeRow.id, {
        kind: 'inbound',
        code: res.data.record.code,
        date: res.data.record.date,
        snCodes: res.data.record.snCodes,
        remark: `${res.data.record.remark} · 质保 ${inboundWarrantyYears} 年`,
      });
      setSnInput('');
      setInboundRemark('');
      if (API_MODE === 'remote') {
        pushToast('已登记', 'success');
        setReloadSeq((n) => n + 1);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '入库登记失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitOutbound = async () => {
    if (!activeRow) return;
    const codes = parseSnCodes(outSnInput);
    setSaving(true);
    try {
      const res = await createOutboundWithSn({
        contractId: activeRow.id,
        hub: 'purchaseContracts',
        contractCode: activeRow.linkedContractCode || activeRow.code,
        customerName: linkedSales?.customer || activeRow.customer,
        brand: activeRow.brand,
        productName: activeRow.title,
        snCodes: codes,
        warrantyYears: outWarrantyYears,
        remark: outRemark || '采购转销售调拨出库',
        operator: user?.name,
      });
      if (API_MODE !== 'remote') addContractExecRecord('purchaseContracts', activeRow.id, {
        kind: 'outbound',
        code: res.data.record.code,
        date: res.data.record.date,
        snCodes: res.data.record.snCodes,
        remark: res.data.record.remark,
      });
      if (codes.length > 0) {
        if (API_MODE !== 'remote') res.data.syncedAssets.forEach((asset, idx) => {
          window.setTimeout(() => {
            addCustomerAsset(asset);
          }, idx * 8);
        });
      }
      setOutSnInput('');
      setOutRemark('');
      if (API_MODE === 'remote') {
        pushToast('已登记', 'success');
        setReloadSeq((n) => n + 1);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '出库登记失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const inboundWarrantyPreview = useMemo(
    () => computeWarrantyEndDate(getTodayStr(), inboundWarrantyYears),
    [inboundWarrantyYears]
  );

  if (loadError) {
    return (
      <PageShell>
        <div role="alert" className="flex items-center gap-3 p-5 text-sm text-slate-600">
          {loadError}
          <button onClick={() => setReloadSeq(n => n + 1)} className="oa-btn-ghost text-xs">重试</button>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 顶部 4 栏上游采购核心指标 */}
      <MetricBand cols={4}>
        <MetricTile
          label="已审批采购总额"
          value={canUnmaskAmount ? `¥${(metrics.totalAmt / 10000).toFixed(1)}` : '¥ **.*'}
          unit={canUnmaskAmount ? `万 · ${metrics.bookedCount} 单` : `万 · 底价已脱敏`}
          icon={canUnmaskAmount ? <ShoppingCart className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          tone="brand"
          highlight={canUnmaskAmount}
        />
        <MetricTile
          label="付款核销进度"
          value={canUnmaskAmount ? `¥${(metrics.paidAmt / 10000).toFixed(1)}` : '—'}
          unit={
            canUnmaskAmount
              ? `万 · 待付 ¥${(Math.max(0, metrics.totalAmt - metrics.paidAmt) / 10000).toFixed(1)}万`
              : '已隐藏'
          }
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={canUnmaskAmount ? metrics.payRate : undefined}
        />
        <MetricTile
          label="到货入库进度"
          value={`${metrics.inboundRate}%`}
          unit={`已入库 ${metrics.inboundDoneCount}/${filtered.length} 单`}
          icon={<PackageCheck className="h-3.5 w-3.5" />}
          tone="teal"
          progress={metrics.inboundRate}
        />
        {erpEnabled ? (
          <MetricTile
            label="进项收票 / ERP 同步"
            value={canUnmaskAmount ? `${metrics.invRate}%` : '—'}
            unit={
              canUnmaskAmount
                ? `已收票 ¥${(metrics.invAmt / 10000).toFixed(1)}万 · ERP ${metrics.synced}/${filtered.length}`
                : `ERP ${metrics.synced}/${filtered.length} 已同步`
            }
            icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
            tone="amber"
            progress={canUnmaskAmount ? metrics.invRate : undefined}
          />
        ) : (
          <MetricTile
            label="进项专票收票进度"
            value={canUnmaskAmount ? `${metrics.invRate}%` : '—'}
            unit={canUnmaskAmount ? `已收 ¥${(metrics.invAmt / 10000).toFixed(1)}万` : '进项收票率'}
            icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
            tone="amber"
            progress={canUnmaskAmount ? metrics.invRate : undefined}
          />
        )}
      </MetricBand>

      {/* 单行筛选与操作工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <FilterPillGroup
            layoutId="pc-status-filter"
            value={statusFilter}
            onChange={setStatusFilter}
            options={statusOptions.map((s) => ({
              value: s,
              label: s,
            }))}
          />
          {!canUnmaskAmount && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200/80">
              <Lock className="h-3 w-3" />
              供应商底价已脱敏
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="h-8 appearance-none rounded-lg border border-[#CBD5E1] bg-white pl-3 pr-8 text-xs font-medium text-slate-700 outline-none transition hover:border-[#94A3B8] focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
            >
              <option value="全部">全部品牌</option>
              {brandOptions.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          </div>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜采购单 / 供应商 / 销单"
            widthClass="w-60"
          />
          {financeTab ? onSwitchInvoice && (
            <button type="button" onClick={onSwitchInvoice} className="oa-btn-ghost h-8 text-xs">
              切换至销项开票
            </button>
          ) : (
            <button
              type="button"
              disabled={!canUnmaskAmount}
              onClick={launchPurchaseWorkflow}
              className="oa-btn-brand h-8 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增采购合同
            </button>
          )}
        </div>
      </FilterToolbar>

      {/* 上游采购合同列表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-[900px] text-xs">
            <thead>
              <tr>
                <SortableTh
                  label="采购合同与关联销单"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-4 pr-2"
                />
                <th className="px-2.5 py-2.5">原厂品牌 / 供应商</th>
                <SortableTh
                  label="采购含税额"
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className="px-2.5"
                />
                <th className="whitespace-nowrap px-2.5 py-2.5">入库进度</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">付款核销进度</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">状态</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={7}
                  title={API_MODE === 'remote' && remotePurchases === null ? '加载中…' : '暂无符合条件的采购合同'}
                  onReset={() => {
                    setStatusFilter('全部');
                    setBrandFilter('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filtered.map((row) => {
                  const paid = row.receivedAmount ?? 0;
                  const payPct = row.amount
                    ? Math.min(100, Math.round((paid / row.amount) * 100))
                    : 0;
                  const inbound = getInboundSummary(row);
                  const ownerDisplay = safePurchaseOwner(row.owner);

                  return (
                    <tr
                      key={row.id}
                      onClick={() => openPurchaseDrawer(row)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[245px] pl-4 pr-2 py-2.5">
                        <div
                          className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]"
                          title={row.title}
                        >
                          {row.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <CodeChip
                            value={row.code}
                            onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                          />
                          {row.linkedContractCode && (
                            <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#1D46B8]">
                              销 {row.linkedContractCode.slice(-4)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="max-w-[225px] px-2.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <VendorLogo
                            brand={row.brand || ''}
                            size="xs"
                            variant="pill"
                          />
                          <span className="truncate font-medium text-slate-800" title={row.customer}>
                            {row.customer}
                          </span>
                        </div>
                        <div className="mt-1">
                          <AvatarChip name={ownerDisplay} showName size="sm" />
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        {canUnmaskAmount ? (
                          <AmountCell
                            value={Number(((row.amount || 0) / 10000).toFixed(1))}
                            unit="万"
                            decimals={1}
                          />
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono text-[12px] font-medium text-slate-400">
                            <Lock className="h-3 w-3" />
                            ¥ **.*万
                          </span>
                        )}
                        <div className="mt-0.5 text-[10.5px] tabular-nums text-slate-400">
                          {formatContractDate(row.date, 'iso', '-')}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        <div className="flex items-center gap-1.5 text-[11.5px] font-medium tabular-nums text-slate-700">
                          {inbound.done ? (
                            <span className="text-[#0F8A5F]">{inbound.label}</span>
                          ) : inbound.partial ? (
                            <span className="text-[#0E7490]">{inbound.label}</span>
                          ) : (
                            <span className="text-slate-500">{inbound.label}</span>
                          )}
                          {inbound.snTotal > 0 && (
                            <span className="rounded bg-emerald-50 px-1.5 py-px font-mono text-[10px] text-[#0F8A5F]">
                              {inbound.snTotal} 台
                            </span>
                          )}
                        </div>
                        <div className="mt-1">
                          <ProgressBar
                            value={inbound.pct}
                            showLabel={false}
                            widthClass="w-16"
                            tone={inbound.pct >= 100 ? 'emerald' : 'teal'}
                          />
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        <div className="font-semibold tabular-nums text-slate-800">
                          {maskMoneyText(paid, canUnmaskAmount, 'wan')}
                          {canUnmaskAmount && <span className="ml-1 text-[10.5px] font-normal text-slate-400">
                            {payPct}%
                          </span>}
                        </div>
                        {canUnmaskAmount && <div className="mt-1">
                          <ProgressBar
                            value={payPct}
                            showLabel={false}
                            widthClass="w-16"
                            tone={payPct >= 100 ? 'emerald' : 'brand'}
                          />
                        </div>}
                        <div className="mt-1 text-[11px] tabular-nums text-slate-500">
                          {row.expiryDate ? `${row.expiryDate} 到期` : '未填到期日'}
                        </div>
                      </td>

                      <td
                        className="whitespace-nowrap px-2.5 py-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1.5">
                          <StatusBadge value={row.status} />
                          {erpEnabled &&
                            (row.erpSynced ? (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                                <CheckCircle2 className="h-2.5 w-2.5" />
                                ERP
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={API_MODE === 'remote'}
                              onClick={() => syncContractToErp(row.id, 'purchaseContracts')}
                                className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] transition hover:bg-amber-100"
                              >
                                {API_MODE === 'remote' ? '待同步' : '推 ERP'}
                              </button>
                            ))}
                        </div>
                      </td>

                      <td
                        className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <ActionPill onClick={() => openPurchaseDrawer(row)}>{action}</ActionPill>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={purchases.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            {
              label: '采购总额',
              value: maskMoneyText(metrics.totalAmt, canUnmaskAmount, 'wan'),
              tone: 'brand',
            },
            { label: '付款率', value: canUnmaskAmount ? `${metrics.payRate}%` : '—', tone: 'emerald' },
          ]}
        />
      </DataTableCard>

      {/* 上游采购合同履约详情抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveId(null)}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        badge={
          activeRow ? (
            <div className="flex items-center gap-1.5">
              <VendorLogo brand={activeRow.brand || ''} size="xs" variant="pill" />
              <StatusBadge value={activeRow.status} />
            </div>
          ) : undefined
        }
        tone={activeRow?.status === '已完成' ? 'emerald' : 'brand'}
        widthClass="max-w-4xl"
        headerExtra={
          activeRow && erpEnabled && API_MODE !== 'remote' ? (
            <button
              type="button"
              onClick={() => syncContractToErp(activeRow.id, 'purchaseContracts')}
              className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
              {activeRow.erpSynced ? '重推 ERP' : '同步 ERP'}
            </button>
          ) : null
        }
        footer={
          activeRow ? (() => {
            const stageIdx = getStageIndex(activeRow);
            const isCancelled = ['已作废', '已取消', '已驳回', '已撤回'].includes(activeRow.status);
            return (
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500">
                  关联销售合同：
                  {linkedSales
                    ? `${linkedSales.code} · ${linkedSales.customer}`
                    : activeRow.linkedContractCode || '未关联'}
                </span>
                {activeRow.status === '已完成' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F8A5F]">
                    <CheckCircle2 className="h-4 w-4" />
                    采购已完结
                  </span>
                ) : isCancelled ? (
                  <span className="text-xs font-medium text-slate-400">{activeRow.status}</span>
                ) : stageIdx <= 1 ? (
                  <span className="text-xs font-medium text-[#B45309]">
                    当前处于「{activeRow.status || '审批中'}」，审批通过后可登记入库
                  </span>
                ) : stageIdx === 2 ? (
                  detailTab === 'inbound' ? (
                    <span className="text-xs font-medium text-[#1D46B8]">
                      请在上方完成采购入库登记
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDetailTab('inbound')}
                      className="oa-btn-brand text-xs"
                    >
                      去登记入库
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )
                ) : stageIdx === 3 ? (
                  detailTab === 'outbound' ? (
                    <span className="text-xs font-medium text-[#1D46B8]">
                      请在上方完成发货出库登记
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDetailTab('outbound')}
                      className="oa-btn-brand text-xs"
                    >
                      去登记出库
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )
                ) : API_MODE === 'remote' ? <StatusBadge value={activeRow.status} /> : (
                  <button
                    type="button"
                    onClick={() => {
                      updateHubRow('purchaseContracts', activeRow.id, {
                        status: '已完成',
                        progress: 100,
                      });
                      pushToast(`${activeRow.code} 已标记完成`, 'success');
                    }}
                    className="oa-btn-brand text-xs"
                  >
                    标记履约完成
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            );
          })() : null
        }
      >
        {activeRow && (() => {
          const payPct = activeRow.amount
            ? Math.min(100, Math.round((activePaid / activeRow.amount) * 100))
            : 0;
          const inboundRecs = activeRecords.filter((r) => r.kind === 'inbound');
          const outboundRecs = activeRecords.filter((r) => r.kind === 'outbound');
          const invoiceRecs = activeRecords.filter((r) => r.kind === 'invoice');
          const returnRecs = activeRecords.filter((r) => r.kind === 'return');

          const activeOwner = safePurchaseOwner(activeRow.owner);
          const activeInbound = getInboundSummary(activeRow);

          return (
            <div className="space-y-4 text-xs">
              {/* 单层清爽采购顶栏 + 履约阶段进度轨（零套盒） */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:pr-5">
                    {canUnmaskAmount && <RingGauge
                      value={payPct}
                      size={64}
                      strokeWidth={6}
                      color={payPct >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel="已付款"
                    />}
                    <div>
                      <div className="text-[11px] font-medium text-slate-400">采购含税总额</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                        {maskMoneyText(activeRow.amount, canUnmaskAmount, 'yuan')}
                      </div>
                      <div className="mt-1 text-[11px] tabular-nums text-slate-500">
                        进项收票 {maskMoneyText(activeInvoiced, canUnmaskAmount, 'yuan')}
                      </div>
                    </div>
                  </div>

                  <div className="grid flex-1 grid-cols-2 gap-x-5 gap-y-3 border-t border-[#EDF2F7] pt-3.5 sm:grid-cols-4 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                    {[
                      {
                        label: '已付货款',
                        value: (
                          <span className="text-[13px] font-bold tabular-nums text-[#0F8A5F]">
                            {maskMoneyText(activePaid, canUnmaskAmount, 'yuan')}
                          </span>
                        ),
                      },
                      {
                        label: '剩余应付',
                        value: (
                          <span
                            className={`text-[13px] font-bold tabular-nums ${
                              activeUnpaid > 0 ? 'text-[#DC2626]' : 'text-slate-400'
                            }`}
                          >
                            {maskMoneyText(activeUnpaid, canUnmaskAmount, 'yuan')}
                          </span>
                        ),
                      },
                      {
                        label: '到货入库',
                        value: (
                          <span
                            className={
                              activeInbound.done
                                ? 'text-[#0F8A5F]'
                                : activeInbound.partial
                                ? 'text-[#0E7490]'
                                : 'text-slate-600'
                            }
                          >
                            {activeInbound.label}
                          </span>
                        ),
                      },
                      {
                        label: '采购负责人',
                        value: <AvatarChip name={activeOwner} showName size="sm" />,
                      },
                    ].map((it) => (
                      <div key={it.label} className="min-w-0">
                        <div className="text-[11px] font-medium text-slate-400">{it.label}</div>
                        <div className="mt-1 text-xs font-semibold text-slate-900">{it.value}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <DrawerStepRail
                  steps={PURCHASE_STAGES.map((s) => ({ key: s, label: s }))}
                  currentIndex={getStageIndex(activeRow)}
                  completedAll={activeRow.status === '已完成'}
                  locked={['已作废', '已取消', '已驳回', '已撤回'].includes(activeRow.status)}
                  className="!rounded-none !border-0 !border-t !border-[#EDF2F7] !bg-[#F8FAFD]/85 !shadow-none"
                />
              </div>

              <DrawerSection noPadding>
                <div className="flex flex-wrap items-center gap-1 border-b border-[#EDF2F7] bg-[#F8FAFD] px-4 py-2">
                  {visibleTabs.map((t) => {
                    const active = detailTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDetailTab(t.id)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? 'bg-[#2356D8] text-white shadow-sm'
                            : 'text-slate-600 hover:bg-white hover:text-[#1D46B8]'
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}
                </div>

                <div className="p-5">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={detailTab}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.14 }}
                    >
                      {detailTab === 'main' && (
                        <div className="rounded-lg bg-[#F8FAFD] px-4 py-4">
                          <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
                            {[
                              {
                                label: '采购单号',
                                value: (
                                  <CodeChip
                                    value={activeRow.code}
                                    onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                                  />
                                ),
                              },
                              { label: '上游供应商', value: activeRow.customer },
                              {
                                label: '原厂品牌',
                                value: (
                                  <VendorLogo
                                    brand={activeRow.brand || ''}
                                    size="xs"
                                    variant="pill"
                                  />
                                ),
                              },
                              {
                                label: '关联销售合同',
                                value: linkedSales
                                  ? `${linkedSales.code} · ${linkedSales.customer}`
                                  : activeRow.linkedContractCode || '未绑定',
                              },
                              {
                                label: '下单日期',
                                value: (
                                  <span className="tabular-nums">
                                    {formatContractDate(activeRow.date, 'iso', '-')}
                                  </span>
                                ),
                              },
                              {
                                label: '付款到期日',
                                value: <span className="tabular-nums">{activeRow.expiryDate || '未填写'}</span>,
                              },
                              {
                                label: '采购负责人',
                                value: <AvatarChip name={activeOwner} showName size="sm" />,
                              },
                              {
                                label: '交付备注',
                                value: activeRow.extra || '按合约排期供货',
                              },
                            ].map((it) => (
                              <div key={it.label} className="min-w-0">
                                <div className="text-[11px] font-medium text-slate-400">
                                  {it.label}
                                </div>
                                <div className="mt-1 text-xs font-semibold text-slate-900">
                                  {it.value}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {detailTab === 'payment' &&
                        (!canUnmaskAmount ? (
                          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                              <Lock className="h-4 w-4" />
                            </span>
                            <div className="font-semibold text-slate-700">供应商付款底价已脱敏</div>
                          </div>
                        ) : (
                          <div className="space-y-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                <Banknote className="h-4 w-4 text-[#2356D8]" />
                                登记供应商付款核销
                              </span>
                              {activeUnpaid > 0 && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPayAmount(
                                        String(
                                          Math.min(
                                            activeUnpaid,
                                            Math.round((activeRow.amount || 0) * 0.5)
                                          )
                                        )
                                      )
                                    }
                                    className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8] hover:bg-[#DCE7FE]"
                                  >
                                    50% 到货款
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPayAmount(String(activeUnpaid))}
                                    className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F] hover:bg-emerald-100"
                                  >
                                    全额结清
                                  </button>
                                </div>
                              )}
                            </div>

                            {activeUnpaid > 0 ? (
                              <>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                  <input
                                    type="number"
                                    min={0}
                                    value={payAmount}
                                    onChange={(e) => setPayAmount(e.target.value)}
                                    placeholder={`最高可付 ¥${activeUnpaid.toLocaleString('zh-CN')}`}
                                    className={`oa-input h-8 py-1 tabular-nums sm:col-span-4 ${
                                      payValidation && !payValidation.ok
                                        ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                        : ''
                                    }`}
                                  />
                                  <input
                                    value={payBankNo}
                                    onChange={(e) => setPayBankNo(e.target.value)}
                                    placeholder="银行回单流水号"
                                    className="oa-input h-8 py-1 font-mono sm:col-span-3"
                                  />
                                  <input
                                    value={payRemark}
                                    onChange={(e) => setPayRemark(e.target.value)}
                                    placeholder="付款摘要"
                                    className="oa-input h-8 py-1 sm:col-span-3"
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      !approved || submittingPay ||
                                      !payAmount.trim() ||
                                      Boolean(payValidation && !payValidation.ok)
                                    }
                                    onClick={handleSubmitPayment}
                                    className="oa-btn-brand h-8 justify-center sm:col-span-2"
                                  >
                                    {submittingPay ? '提交中...' : '确认付款'}
                                  </button>
                                </div>

                                {payValidation && !payValidation.ok && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
                                    <span className="inline-flex items-center gap-1.5">
                                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                      {payValidation.message}
                                    </span>
                                    {payValidation.excess > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setPayAmount(String(activeUnpaid))}
                                        className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 hover:bg-rose-100/50"
                                      >
                                        调整为 ¥{activeUnpaid.toLocaleString('zh-CN')}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3.5 py-2.5 font-medium text-[#0F8A5F]">
                                <CheckCircle2 className="h-4 w-4" />
                                本采购单货款已 100% 付清。
                              </div>
                            )}
                            <VerificationHistory
                              records={fulfillment?.paymentVerifications?.filter(record => record.purchaseOrderId === activeId)}
                              flows={fulfillment?.cashFlows ?? []}
                            />
                          </div>
                        ))}

                      {detailTab === 'invoice' &&
                        (!canUnmaskAmount ? (
                          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                              <Lock className="h-4 w-4" />
                            </span>
                            <div className="font-semibold text-slate-700">进项发票金额已脱敏</div>
                          </div>
                        ) : (
                          <div className="space-y-3.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
                              <span className="font-semibold text-slate-800">进项专票登记</span>
                              <span className="tabular-nums text-slate-500">
                                已收票{' '}
                                <strong className="text-[#2356D8]">
                                  ¥{activeInvoiced.toLocaleString('zh-CN')}
                                </strong>{' '}
                                · 待收{' '}
                                <strong className="text-[#B45309]">
                                  ¥{activeRemainInv.toLocaleString('zh-CN')}
                                </strong>
                              </span>
                            </div>

                            {activeRemainInv > 0 ? (
                              <>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                  <input
                                    type="number"
                                    min={0}
                                    value={invAmount}
                                    onChange={(e) => setInvAmount(e.target.value)}
                                    placeholder={`最高可录 ¥${activeRemainInv.toLocaleString('zh-CN')}`}
                                    className={`oa-input h-8 py-1 tabular-nums sm:col-span-4 ${
                                      invValidation && !invValidation.ok
                                        ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                        : ''
                                    }`}
                                  />
                                  <input
                                    value={invCode}
                                    onChange={(e) => setInvCode(e.target.value)}
                                    placeholder="进项专票号码"
                                    className="oa-input h-8 py-1 font-mono sm:col-span-3"
                                  />
                                  <input
                                    type="number" min={0} max={100} step="0.01"
                                    aria-label="进项税率（%）"
                                    value={invTaxRate}
                                    onChange={e => setInvTaxRate(e.target.value)}
                                    placeholder="税率（%）"
                                    className="oa-input h-8 py-1 sm:col-span-3"
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      !approved || saving || !invAmount.trim() || !invTaxRate.trim() ||
                                      Number(invTaxRate) < 0 || Number(invTaxRate) > 100 ||
                                      Boolean(invValidation && !invValidation.ok)
                                    }
                                    onClick={handleSubmitInputInvoice}
                                    className="oa-btn-brand h-8 justify-center sm:col-span-2"
                                  >
                                    登记进项票
                                  </button>
                                  <input
                                    value={invRemark}
                                    onChange={e => setInvRemark(e.target.value)}
                                    placeholder="进项票备注"
                                    className="oa-input h-8 py-1 sm:col-span-12"
                                  />
                                </div>

                                {invValidation && !invValidation.ok && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
                                    <span className="inline-flex items-center gap-1.5">
                                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                      {invValidation.message}
                                    </span>
                                    {invValidation.excess > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setInvAmount(String(activeRemainInv))}
                                        className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 hover:bg-rose-100/50"
                                      >
                                        调整为 ¥{activeRemainInv.toLocaleString('zh-CN')}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3.5 py-2.5 font-medium text-[#0F8A5F]">
                                <CheckCircle2 className="h-4 w-4" />
                                本采购单进项发票已全额收齐。
                              </div>
                            )}

                            <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                              {invoiceRecs.length === 0 ? (
                                <div className="py-5 text-center text-slate-400">暂无进项票记录</div>
                              ) : (
                                invoiceRecs.map((r) => (
                                  <div
                                    key={r.id}
                                    className="flex items-center justify-between gap-2 py-2.5"
                                  >
                                    <div>
                                      <span className="font-mono font-semibold text-[#1D46B8]">
                                        {r.code}
                                      </span>
                                      <span className="ml-2 text-slate-600">{r.remark}</span>
                                    </div>
                                    <div className="flex items-center gap-3 tabular-nums">
                                      <span className="font-bold text-[#0F8A5F]">
                                        ¥{(r.amount || 0).toLocaleString('zh-CN')}
                                      </span>
                                      <span className="text-[11px] text-slate-400">
                                        {formatContractDate(r.date, 'iso', '-')}
                                      </span>
                                    </div>
                                  </div>
                                ))
                              )}
                            </div>
                          </div>
                        ))}

                      {detailTab === 'inbound' && (
                        <div className="space-y-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                              <PackageCheck className="h-4 w-4 text-[#0F8A5F]" />
                              采购入库登记
                            </span>
                            <span className="text-[11px] tabular-nums text-[#0F8A5F]">
                              维保期至 {inboundWarrantyPreview}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <div className="relative sm:col-span-3">
                              <select
                                value={warehouse}
                                onChange={(e) => setWarehouse(e.target.value)}
                                className="oa-input h-8 appearance-none py-1 pr-8 text-xs"
                              >
                                {WAREHOUSE_OPTIONS.map((wh) => (
                                  <option key={wh} value={wh}>
                                    {wh}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                            </div>
                            <input
                              value={snInput}
                              onChange={(e) => setSnInput(e.target.value)}
                              placeholder="设备 SN 码，多个以逗号分隔"
                              className="oa-input h-8 py-1 font-mono sm:col-span-5"
                            />
                            <div className="relative sm:col-span-2">
                              <select
                                value={inboundWarrantyYears}
                                onChange={(e) => setInboundWarrantyYears(Number(e.target.value))}
                                className="oa-input h-8 appearance-none py-1 pr-7 text-xs tabular-nums"
                              >
                                {WARRANTY_YEAR_OPTIONS.map((yr) => (
                                  <option key={yr} value={yr}>
                                    质保 {yr} 年
                                  </option>
                                ))}
                              </select>
                              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                            </div>
                            <button
                              type="button"
                              disabled={saving || !snInput.trim() || (API_MODE === 'remote' && activeRow.status !== '待入库')}
                              onClick={handleSubmitInbound}
                              className="oa-btn-brand h-8 justify-center sm:col-span-2"
                            >
                              登记入库
                            </button>
                          </div>
                          <input
                            value={inboundRemark}
                            onChange={(e) => setInboundRemark(e.target.value)}
                            placeholder="库位 / 验货备注（选填）"
                            className="oa-input h-8 py-1 text-xs"
                          />

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {inboundRecs.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无入库单记录</div>
                            ) : (
                              inboundRecs.map((r) => (
                                <div key={r.id} className="py-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="font-mono font-semibold text-[#1D46B8]">
                                      {r.code}
                                    </span>
                                    <span className="text-[11px] tabular-nums text-slate-400">
                                      {formatContractDate(r.date, 'iso', '-')} · {r.operator}
                                    </span>
                                  </div>
                                  <div className="mt-1 text-slate-600">{r.remark}</div>
                                  {r.snCodes && r.snCodes.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                      {r.snCodes.map((sn) => (
                                        <span
                                          key={sn}
                                          className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200"
                                        >
                                          SN: {sn}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}

                      {detailTab === 'outbound' && (
                        <div className="space-y-3.5">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <input
                              value={outSnInput}
                              onChange={(e) => setOutSnInput(e.target.value)}
                              placeholder="出库设备 SN 码，多个以逗号分隔"
                              className="oa-input h-8 py-1 font-mono sm:col-span-4"
                            />
                            <div className="relative sm:col-span-2">
                              <select
                                value={outWarrantyYears}
                                onChange={(e) => setOutWarrantyYears(Number(e.target.value))}
                                className="oa-input h-8 appearance-none py-1 pr-7 text-xs tabular-nums"
                              >
                                {WARRANTY_YEAR_OPTIONS.map((yr) => (
                                  <option key={yr} value={yr}>
                                    维保 {yr} 年
                                  </option>
                                ))}
                              </select>
                              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                            </div>
                            <input
                              value={outRemark}
                              onChange={(e) => setOutRemark(e.target.value)}
                              placeholder="调拨发运说明 / 物流单号"
                              className="oa-input h-8 py-1 sm:col-span-4"
                            />
                            <button
                              type="button"
                              disabled={saving || !outSnInput.trim() || (API_MODE === 'remote' && activeRow.status !== '待出库')}
                              onClick={handleSubmitOutbound}
                              className="oa-btn-brand h-8 justify-center sm:col-span-2"
                            >
                              <PackageMinus className="h-3.5 w-3.5" />
                              登记出库
                            </button>
                          </div>

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {outboundRecs.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无出库单记录</div>
                            ) : (
                              outboundRecs.map((r) => (
                                <div key={r.id} className="py-2.5">
                                  <div className="flex items-center justify-between">
                                    <span className="font-mono font-semibold text-[#1D46B8]">
                                      {r.code}
                                    </span>
                                    <span className="text-[11px] tabular-nums text-slate-400">
                                      {formatContractDate(r.date, 'iso', '-')} · {r.operator}
                                    </span>
                                  </div>
                                  <div className="mt-1 text-slate-600">{r.remark}</div>
                                  {r.snCodes && r.snCodes.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                      {r.snCodes.map((sn) => (
                                        <span
                                          key={sn}
                                          className="rounded bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]"
                                        >
                                          SN: {sn}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}

                      {detailTab === 'return' && (
                        <div className="space-y-3.5">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <input
                              type="number"
                              min={0}
                              disabled={!canUnmaskAmount}
                              value={returnAmount}
                              onChange={(e) => setReturnAmount(e.target.value)}
                              placeholder={canUnmaskAmount ? '退货冲红金额' : '底价权限受限'}
                              className="oa-input h-8 py-1 tabular-nums sm:col-span-4 disabled:bg-slate-100"
                            />
                            <input
                              value={returnRemark}
                              onChange={(e) => setReturnRemark(e.target.value)}
                              placeholder="DOA 换货或采购退还原因"
                              className="oa-input h-8 py-1 sm:col-span-5"
                            />
                            <button
                              type="button"
                              disabled={
                                !canUnmaskAmount ||
                                !approved || saving || Number(returnAmount) <= 0 ||
                                Number(returnAmount) > (activeRow.amount || 0)
                              }
                              onClick={async () => {
                                const amt = Number(returnAmount);
                                if (!amt || amt <= 0) return;
                                if (API_MODE === 'remote') {
                                  setSaving(true);
                                  try {
                                    await registerReturn('purchaseOrders', activeRow.id, amt, returnRemark.trim());
                                    pushToast('已登记退还', 'success');
                                    setReloadSeq(n => n + 1);
                                  } catch {
                                    pushToast('退还未登记，请核对可退金额和权限', 'error');
                                    return;
                                  } finally {
                                    setSaving(false);
                                  }
                                } else addContractExecRecord('purchaseContracts', activeRow.id, {
                                  kind: 'return',
                                  code: `TH-${Date.now().toString().slice(-6)}`,
                                  date: getTodayStr(),
                                  amount: amt,
                                  remark: returnRemark.trim() || '上游采购退还单据',
                                });
                                setReturnAmount('');
                                setReturnRemark('');
                              }}
                              className="oa-btn-ghost h-8 justify-center border-rose-200 text-[#BE123C] hover:bg-rose-50/50 sm:col-span-3"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              登记采购退还
                            </button>
                          </div>

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {returnRecs.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无采购退还记录</div>
                            ) : (
                              returnRecs.map((r) => (
                                <div
                                  key={r.id}
                                  className="flex items-center justify-between gap-2 py-2.5"
                                >
                                  <div>
                                    <span className="font-mono font-semibold text-[#BE123C]">
                                      {r.code}
                                    </span>
                                    <span className="ml-2 text-slate-600">{r.remark}</span>
                                  </div>
                                  <span className="font-semibold tabular-nums text-[#BE123C]">
                                    {maskMoneyText(r.amount, canUnmaskAmount, 'yuan')} · {formatContractDate(r.date, 'iso', '-')}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>
      {approval && <ContractApprovalModal {...approval} onClose={() => setApproval(null)}
        onSubmitted={() => { setApproval(null); setReloadSeq(n => n + 1); }} />}
    </PageShell>
  );
};
