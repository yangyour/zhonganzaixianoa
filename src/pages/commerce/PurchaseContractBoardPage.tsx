import { VerificationHistory } from '@/components/commerce/VerificationHistory';
import { ContractApprovalModal } from '@/components/commerce/ContractApprovalModal';
import { SnBarcodeScannerInput } from '@/components/commerce/SnBarcodeScannerInput';
import { listSuppliers, type SupplierMasterRecord } from '@/services/api/assetChannel.api';
import { purchaseApproved, type SalesContractFulfillmentAggregate, generateIdempotencyKey, registerReturn } from '@/services/api/commerce.api';
import { copyText } from '@/utils/copyText';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Banknote,
  Building2,
  CheckCircle2,
  ChevronRight,
  FileSpreadsheet,
  Loader2,
  Lock,
  PackageCheck,
  PackageMinus,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  SlidersHorizontal,
  Ticket,
  Wallet,
  X,
} from 'lucide-react';
import { useViewport } from '@/hooks/useViewport';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import { VendorLogo, normalizeVendorName } from '@/components/common/VendorLogo';
import { VendorRebateAndCreditDrawer } from '@/components/operation/VendorRebateAndCreditDrawer';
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
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { SavedViewBar } from '@/components/ui/SavedViewBar';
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
  validateInvoiceAmount,
  validatePaymentAmount,
  type NormalizedPurchaseOrderRow,
} from '@/services/api/commerce.api';
import { diffDaysFromToday } from '@/services/api/commerceUpgrade.api';
import {
  applyPurchaseOrderRebate,
  formatWanAmount,
  getSupplierCreditWaterline,
  listVendorRebateVouchers,
  type SupplierCreditWaterline,
  type VendorRebateVoucher,
} from '@/services/api/vendorRebate.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type { ContractExecRecord, HubRow } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const PURCHASE_STAGES = ['草稿', '审批中', '待入库', '待出库', '已出库', '已完成'] as const;
const WAREHOUSE_OPTIONS = ['深圳总部主仓', '华东分仓', '项目直发仓'] as const;
const WARRANTY_YEAR_OPTIONS = [1, 2, 3, 5] as const;
const KPI_TILE_CLS =
  'min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5 [&_.oa-metric-val]:!text-[19px] sm:[&_.oa-metric-val]:!text-[22px] xl:[&_.oa-metric-val]:!text-[25px]';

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
  const { isMobile, isCompact, isDesktop } = useViewport();
  const [loadError, setLoadError] = useState('');
  const {
    user,
    getVisibleHubRows,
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
  const [supplierMaster, setSupplierMaster] = useState<SupplierMasterRecord[]>([]);
  const [creditWaterlines, setCreditWaterlines] = useState<SupplierCreditWaterline[]>([]);
  const [availableVouchers, setAvailableVouchers] = useState<VendorRebateVoucher[]>([]);
  const [rebateDrawerOpen, setRebateDrawerOpen] = useState(false);
  const [selectedVoucherId, setSelectedVoucherId] = useState('');
  const [rebateDeductAmt, setRebateDeductAmt] = useState('');
  const [applyingRebate, setApplyingRebate] = useState(false);
  const [approval, setApproval] = useState<{ purchase: boolean; sale?: HubRow } | null>(null);
  const [saving, setSaving] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);
  const [fulfillment, setFulfillment] = useState<SalesContractFulfillmentAggregate | null>(null);
  const purchases = API_MODE === 'remote' ? remotePurchases ?? [] : storePurchases;

  // 使用 ref 持有非原始类型降级数据，避免 useEffect 触发重复请求
  const storePurchasesRef = useRef(storePurchases);
  storePurchasesRef.current = storePurchases;
  const canReadVouchers = hasPermission('field:unmaskAmount');
  const currentUserId = user?.id ?? '';

  useEffect(() => {
    const controller = new AbortController();
    void listSuppliers({ status: '启用' }, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setSupplierMaster(res.items);
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      getSupplierCreditWaterline(controller.signal),
      canReadVouchers ? listVendorRebateVouchers({ status: 'available' }, controller.signal) : Promise.resolve([]),
    ])
      .then(([waterlines, vouchers]) => {
        if (!controller.signal.aborted) {
          setCreditWaterlines(waterlines);
          setAvailableVouchers(vouchers);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [currentUserId, reloadSeq, canReadVouchers]);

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
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<PurchaseTab>('main');
  const [detailState, setDetailState] = useState<'ready' | 'loading' | 'failed'>('ready');
  const [detailRetry, setDetailRetry] = useState(0);
  const hasFilters = statusFilter !== '全部' || brandFilter !== '全部' || Boolean(keyword.trim());
  const resetFilters = () => {
    setStatusFilter('全部');
    setBrandFilter('全部');
    setKeyword('');
  };
  const orderCode = (value: string) => (
    <button
      type="button"
      title={`复制 ${value}`}
      aria-label={`复制采购单号 ${value}`}
      className="inline-flex min-w-0 max-w-full rounded-md hover:ring-1 hover:ring-[#C7D8FE]"
      onClick={async (event) => {
        event.stopPropagation();
        try {
          await copyText(value);
          pushToast(`已复制 ${value}`, 'info');
        } catch {
          pushToast('复制失败，请手动复制采购单号', 'warning');
        }
      }}
    >
      <CodeChip value={value} copyable={false} />
    </button>
  );
  const activeTabBtnRef = useRef<HTMLButtonElement | null>(null);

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
  const [inboundSns, setInboundSns] = useState<string[]>([]);
  const [inboundWarrantyYears, setInboundWarrantyYears] = useState<number>(3);
  const [inboundRemark, setInboundRemark] = useState('');

  // 出库 / 退还表单
  const [outboundSns, setOutboundSns] = useState<string[]>([]);
  const [outWarrantyYears, setOutWarrantyYears] = useState<number>(3);
  const [outRemark, setOutRemark] = useState('');
  const [returnAmount, setReturnAmount] = useState('');
  const [returnRemark, setReturnRemark] = useState('');

  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === detailTab)) {
      setDetailTab('main');
    }
  }, [visibleTabs, detailTab]);

  useEffect(() => {
    if (!activeId) return;
    const id = window.requestAnimationFrame(() => {
      const button = activeTabBtnRef.current;
      const rail = button?.parentElement;
      if (!button || !rail || rail.scrollWidth <= rail.clientWidth) return;
      rail.scrollTo({
        left: rail.scrollLeft + button.getBoundingClientRect().left - rail.getBoundingClientRect().left
          - (rail.clientWidth - button.offsetWidth) / 2,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(id);
  }, [detailTab, activeId]);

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
      setDetailState('ready');
      setFulfillment(null);
      return;
    }
    setDetailState('loading');
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await getSalesContractFulfillment(activeRowContractId, {}, controller.signal);
        if (!controller.signal.aborted && res.source === 'remote') {
          setFulfillment(res.data);
        }
        if (!controller.signal.aborted) setDetailState('ready');
      } catch {
        if (!controller.signal.aborted) {
          setFulfillment(null);
          setDetailState('failed');
        }
      }
    })();
    return () => controller.abort();
  }, [activeRowContractId, activeId, reloadSeq, detailRetry]);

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
    setApproval({ purchase: true });
  };

  const openPurchaseDrawer = (row: HubRow) => {
    setFulfillment(null);
    setActiveId(row.id);
    setDetailTab(financeTab || 'main');
    setPayAmount('');
    setPayBankNo('');
    setPayRemark('');
    setSelectedVoucherId('');
    setRebateDeductAmt('');
    setInvAmount('');
    setInvTaxRate('13');
    setInvCode('');
    setInvRemark('');
    setInboundSns([]);
    setInboundRemark('');
    setOutboundSns([]);
    setOutRemark('');
    setReturnAmount('');
    setReturnRemark('');
  };

  const matchingVouchers = useMemo(() => {
    if (!activeRow?.brand) return [];
    const norm = normalizeVendorName(activeRow.brand) || activeRow.brand.trim();
    return availableVouchers.filter(
      (v) =>
        v.status === 'available' &&
        v.remainingAmount > 0 &&
        (normalizeVendorName(v.vendorName) || v.vendorName) === norm
    );
  }, [activeRow?.brand, availableVouchers]);

  const handleApplyRebateVoucher = async () => {
    if (!activeRow || !selectedVoucherId) return;
    if (!canUnmaskAmount) {
      pushToast('当前账号无供应商底价明文权限，无法抵扣货款', 'warning');
      return;
    }
    const voucher = matchingVouchers.find((v) => v.id === selectedVoucherId);
    if (!voucher) {
      pushToast('请选择有效的同品牌原厂返点券', 'warning');
      return;
    }
    const amt = Number(rebateDeductAmt);
    const maxAllowed = Math.min(voucher.remainingAmount, activeUnpaid);
    if (!Number.isFinite(amt) || amt <= 0 || amt > maxAllowed + 0.001) {
      pushToast(`抵扣金额须在 0 ~ ¥${maxAllowed.toLocaleString('zh-CN')} 之间`, 'warning');
      return;
    }
    setApplyingRebate(true);
    try {
      await applyPurchaseOrderRebate(activeRow.id, {
        voucherId: voucher.id,
        deductAmount: amt,
        idempotencyKey: generateIdempotencyKey('rebate'),
      });
      if (API_MODE !== 'remote') {
        recordPurchasePayment(activeRow.id, amt, `原厂返点抵扣 · ${voucher.voucherNo}`);
      }
      pushToast(`已使用返点券 ${voucher.voucherNo} 抵扣 ¥${amt.toLocaleString('zh-CN')}`, 'success');
      setSelectedVoucherId('');
      setRebateDeductAmt('');
      setReloadSeq((n) => n + 1);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '返点抵扣失败', 'warning');
    } finally {
      setApplyingRebate(false);
    }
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
    if (inboundSns.length === 0) {
      pushToast('请扫码或录入至少一条设备 SN 码', 'warning');
      return;
    }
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
        snCodes: inboundSns,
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
      setInboundSns([]);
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
    if (outboundSns.length === 0) {
      pushToast('请扫码或录入至少一条出库设备 SN 码', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await createOutboundWithSn({
        contractId: activeRow.id,
        hub: 'purchaseContracts',
        contractCode: activeRow.linkedContractCode || activeRow.code,
        customerName: linkedSales?.customer || activeRow.customer,
        brand: activeRow.brand,
        productName: activeRow.title,
        snCodes: outboundSns,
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
      if (outboundSns.length > 0) {
        if (API_MODE !== 'remote') res.data.syncedAssets.forEach((asset, idx) => {
          window.setTimeout(() => {
            addCustomerAsset(asset);
          }, idx * 8);
        });
      }
      setOutboundSns([]);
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

  const returnExceedsTotal = useMemo(() => {
    if (!activeRow || returnAmount.trim() === '') return false;
    return Number(returnAmount) > (activeRow.amount || 0);
  }, [activeRow, returnAmount]);

  const getExpiryHint = (expiryDate?: string, unpaid?: boolean) => {
    if (!expiryDate) return { text: '未填到期日', tone: 'text-slate-400' };
    const diff = diffDaysFromToday(expiryDate);
    if (unpaid && diff !== null) {
      if (diff < 0) {
        return { text: `超期 ${Math.abs(diff)} 天`, tone: 'font-semibold text-[#DC2626]' };
      }
      if (diff <= 7) {
        return {
          text: diff === 0 ? '今日到期' : `剩 ${diff} 天到期`,
          tone: 'font-semibold text-[#B45309]',
        };
      }
    }
    return { text: `${expiryDate} 到期`, tone: 'text-slate-500' };
  };

  if (loadError) {
    return (
      <PageShell>
        <div className="p-4 sm:p-6">
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE4F0] bg-white px-5 py-4 text-sm text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          >
            <span className="inline-flex items-center gap-2.5 font-medium">
              <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626]" />
              <span>{loadError}</span>
            </span>
            <button
              type="button"
              onClick={() => setReloadSeq((n) => n + 1)}
              className="oa-btn-subtle h-8 px-3 text-xs active:scale-[0.98]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试
            </button>
          </div>
        </div>
      </PageShell>
    );
  }

  const displayAmount = (amount: number) => {
    const compact = Math.abs(amount) >= 10000;
    return {
      value: compact ? `¥${(amount / 10000).toFixed(1)}` : `¥${amount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`,
      unit: compact ? '万' : '',
    };
  };
  const totalPurchase = displayAmount(metrics.totalAmt);
  const totalPaid = displayAmount(metrics.paidAmt);
  const totalUnpaid = displayAmount(Math.max(0, metrics.totalAmt - metrics.paidAmt));
  const totalInvoiced = displayAmount(metrics.invAmt);
  return (
    <PageShell>
      {/* 顶部 4 栏上游采购核心指标（手机端紧凑 2×2，桌面端 4 列） */}
      <MetricBand
        cols={4}
        className="px-3 py-2.5 sm:px-4 sm:py-3 lg:px-6 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
      >
        <MetricTile
          label="已审批采购总额"
          value={canUnmaskAmount ? totalPurchase.value : '¥ **.*'}
          unit={canUnmaskAmount ? totalPurchase.unit : undefined}
          subLabel={canUnmaskAmount ? `共 ${metrics.bookedCount} 单` : '底价已隐藏'}
          icon={canUnmaskAmount ? <ShoppingCart className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          tone="brand"
          highlight={canUnmaskAmount}
          className={KPI_TILE_CLS}
        />
        <MetricTile
          label="付款核销进度"
          value={canUnmaskAmount ? totalPaid.value : '—'}
          unit={canUnmaskAmount ? totalPaid.unit : undefined}
          subLabel={
            canUnmaskAmount
              ? `待付 ${totalUnpaid.value}${totalUnpaid.unit}`
              : '金额已隐藏'
          }
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={canUnmaskAmount ? metrics.payRate : undefined}
          className={KPI_TILE_CLS}
        />
        <MetricTile
          label="到货入库进度"
          value={`${metrics.inboundRate}%`}
          subLabel={`已入库 ${metrics.inboundDoneCount}/${filtered.length} 单`}
          icon={<PackageCheck className="h-3.5 w-3.5" />}
          tone="teal"
          progress={metrics.inboundRate}
          className={KPI_TILE_CLS}
        />
        {erpEnabled ? (
          <MetricTile
            label="进项收票 / ERP"
            value={canUnmaskAmount ? `${metrics.invRate}%` : '—'}
            subLabel={
              canUnmaskAmount
                ? `已收票 ${totalInvoiced.value}${totalInvoiced.unit} · ERP ${metrics.synced}/${filtered.length}`
                : `ERP 已同步 ${metrics.synced}/${filtered.length}`
            }
            icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
            tone="amber"
            progress={canUnmaskAmount ? metrics.invRate : undefined}
            className={KPI_TILE_CLS}
          />
        ) : (
          <MetricTile
            label="进项专票收票进度"
            value={canUnmaskAmount ? `${metrics.invRate}%` : '—'}
            subLabel={canUnmaskAmount ? `已收 ${totalInvoiced.value}${totalInvoiced.unit}` : '金额已隐藏'}
            icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
            tone="amber"
            progress={canUnmaskAmount ? metrics.invRate : undefined}
            className={KPI_TILE_CLS}
          />
        )}
      </MetricBand>

      {/* 核心总代授信水位摘要卡（单层白卡融入指标区，避免双层顶栏边框碰撞） */}
      {creditWaterlines.length > 0 && (
        <div className="px-3 pb-2.5 sm:px-4 sm:pb-3 lg:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#D8E1EE] bg-white px-3.5 py-2 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4">
            <div className="flex min-w-0 basis-full sm:flex-1 flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-slate-800">
                <Building2 className="h-3.5 w-3.5 text-[#2356D8]" />
                总代授信水位
              </span>
              {creditWaterlines.slice(0, 3).map((w) => {
                const shortName = w.supplierName.replace(/（.*?）|有限公司|信息技术|贸易|投资/g, '');
                const high = w.utilizationPct >= 80;
                return (
                  <div key={w.supplierId} className="inline-flex flex-wrap items-center gap-1.5 tabular-nums">
                    <span className="font-medium text-slate-700">{shortName}</span>
                    <ProgressBar
                      value={w.utilizationPct}
                      showLabel={false}
                      widthClass="w-12"
                      tone={high ? 'rose' : w.utilizationPct >= 65 ? 'amber' : 'brand'}
                    />
                    <span className={`font-semibold ${high ? 'text-[#DC2626]' : 'text-[#2356D8]'}`}>
                      {w.utilizationPct}%
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {canUnmaskAmount ? `余 ¥${formatWanAmount(w.availableCredit)}万` : '已脱敏'}
                    </span>
                    {w.expiringIn7DaysAmount > 0 && (
                      <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                        7天临期{canUnmaskAmount ? ` ¥${formatWanAmount(w.expiringIn7DaysAmount)}万` : ''}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setRebateDrawerOpen(true)}
              className="oa-btn-ghost min-h-9 shrink-0 px-2.5 text-[11px]"
            >
              <Award className="h-3.5 w-3.5 text-[#D97706]" />
              授信与返点池 ({availableVouchers.length})
            </button>
          </div>
        </div>
      )}

      {/* 黄金双行移动端工具条 + 平板/桌面紧凑单行工具条 */}
      <FilterToolbar className="px-3 py-2.5 sm:px-4 lg:px-6">
        {/* 手机端（<768px）：第一行搜索+筛选+新建；第二行单行横滑状态胶囊 */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜采购单 / 供应商 / 销单"
              widthClass="w-full"
              className="min-w-0 flex-1 [&_input]:h-9 [&_input]:text-[13px]"
            />
            <button
              type="button"
              onClick={() => setMobileFilterOpen((v) => !v)}
              aria-expanded={mobileFilterOpen}
              className={`relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[9px] border px-2.5 text-xs font-medium transition ${
                mobileFilterOpen || brandFilter !== '全部'
                  ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                  : 'border-[#D2DCE9] bg-white text-slate-600'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>品牌</span>
              {brandFilter !== '全部' && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2356D8] px-1 text-[10px] font-bold text-white tabular-nums">
                  1
                </span>
              )}
            </button>
            {financeTab ? (
              onSwitchInvoice && (
                <button
                  type="button"
                  onClick={onSwitchInvoice}
                  className="oa-btn-ghost h-9 shrink-0 whitespace-nowrap px-2.5 text-xs"
                >
                  切销项票
                </button>
              )
            ) : (
              <button
                type="button"
                disabled={!canUnmaskAmount}
                onClick={launchPurchaseWorkflow}
                className="oa-btn-create h-9 shrink-0 whitespace-nowrap px-3 text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                新增
              </button>
            )}
          </div>

          <div className="relative -mx-1">
            <div className="overflow-x-auto px-1 pr-6 no-scrollbar">
              <FilterPillGroup
                layoutId="pc-status-filter-mobile"
                value={statusFilter}
                onChange={setStatusFilter}
                className="!flex-nowrap w-max [&_button]:h-8 [&_button]:shrink-0 [&_button]:whitespace-nowrap [&_button]:px-2 [&_button]:text-[11.5px]"
                options={statusOptions.map((s) => ({
                  value: s,
                  label: s,
                }))}
              />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-white via-white/80 to-transparent"
            />
          </div>

          <AnimatePresence initial={false}>
            {mobileFilterOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden"
              >
                <div className="space-y-2 border-t border-[#EDF2F7] pt-2.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                    <span>按上游品牌筛选</span>
                    {brandFilter !== '全部' && (
                      <button
                        type="button"
                        onClick={() => setBrandFilter('全部')}
                        className="inline-flex items-center gap-0.5 text-[#2356D8]"
                      >
                        <X className="h-3 w-3" />
                        清除
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      aria-pressed={brandFilter === '全部'}
                      onClick={() => setBrandFilter('全部')}
                      className={`inline-flex min-h-[34px] items-center rounded-lg border px-2.5 text-xs font-medium transition ${
                        brandFilter === '全部'
                          ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                          : 'border-[#DCE4F0] bg-[#FAFBFD] text-slate-600'
                      }`}
                    >
                      全部品牌
                    </button>
                    {brandOptions.map((b) => (
                      <button
                        key={b}
                        type="button"
                        aria-pressed={brandFilter === b}
                        onClick={() => setBrandFilter(b)}
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
                          brandFilter === b
                            ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                            : 'border-[#DCE4F0] bg-white text-slate-700'
                        }`}
                      >
                        <VendorLogo brand={b} size="xs" />
                        <span>{b}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {!canUnmaskAmount && (
            <div className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-amber-200/80">
              <Lock className="h-3 w-3" />
              供应商底价已隐藏
            </div>
          )}
        </div>

        {/* 平板（满宽均衡双行）与桌面端（>=1280px 单行） */}
        <div className="hidden flex-col gap-2 md:flex xl:flex-row xl:items-center xl:justify-between xl:gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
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
                供应商底价已隐藏
              </span>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 xl:w-auto xl:flex-nowrap xl:justify-end">
            <Select
              aria-label="按品牌筛选"
              size="small"
              showSearch
              optionFilterProp="label"
              popupMatchSelectWidth={false}
              value={brandFilter}
              onChange={setBrandFilter}
              className={`oa-antd-select-xs w-[116px] ${
                brandFilter !== '全部' ? 'oa-antd-select-active' : ''
              }`}
              styles={{ popup: { root: { minWidth: 164 } } }}
              options={[
                { value: '全部', label: '全部品牌' },
                ...brandOptions.map((b) => ({ value: b, label: b })),
              ]}
              labelRender={(props) => {
                const b = String(props.value || '');
                if (!b || b === '全部') return <span>全部品牌</span>;
                return (
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    {normalizeVendorName(b) && <VendorLogo brand={b} size="xs" variant="glyph" />}
                    <span className="truncate">{b}</span>
                  </span>
                );
              }}
              optionRender={(oriOption) => {
                const b = String(oriOption.data.value || '');
                if (b === '全部') return <span className="text-slate-600">全部品牌</span>;
                return (
                  <div className="flex items-center gap-2 py-0.5">
                    {normalizeVendorName(b) && <VendorLogo brand={b} size="xs" variant="glyph" />}
                    <span className="truncate font-medium text-slate-800">{b}</span>
                  </div>
                );
              }}
            />
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜采购单 / 供应商 / 销单"
              widthClass="w-52 xl:w-56"
            />
            {financeTab ? (
              onSwitchInvoice && (
                <button
                  type="button"
                  onClick={onSwitchInvoice}
                  className="oa-btn-ghost ml-auto h-8 whitespace-nowrap text-xs active:scale-[0.98] xl:ml-0"
                >
                  切换至销项开票
                </button>
              )
            ) : (
              <button
                type="button"
                disabled={!canUnmaskAmount}
                onClick={launchPurchaseWorkflow}
                className="oa-btn-create ml-auto h-8 whitespace-nowrap text-xs active:scale-[0.98] xl:ml-0"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                新增采购合同
              </button>
            )}
          </div>
        </div>

        {/* 个人常用筛选视图条 */}
        <div className="mt-2 border-t border-[#EDF2F7] pt-1.5">
          <SavedViewBar
            pageCode={financeTab ? `purchase_contracts_${financeTab}` : 'purchase_contracts'}
            currentFilters={{
              statusFilter,
              brandFilter,
              keyword,
            }}
            onApplyView={(f) => {
              if (typeof f.statusFilter === 'string') setStatusFilter(f.statusFilter);
              if (typeof f.brandFilter === 'string') setBrandFilter(f.brandFilter);
              if (typeof f.keyword === 'string') setKeyword(f.keyword);
            }}
          />
        </div>
      </FilterToolbar>

      {/* 手机端（<768px）：精工采购合同卡片流 */}
      <div className="space-y-2.5 px-3 py-3 pb-[calc(1rem+env(safe-area-inset-bottom))] md:hidden">
        {filtered.length === 0 ? (
          API_MODE === 'remote' && remotePurchases === null ? (
            <div className="space-y-2.5" aria-busy="true" aria-label="采购合同加载中">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="space-y-3 rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="oa-skeleton h-5 w-20 rounded-full" />
                    <span className="oa-skeleton h-5 w-16 rounded-full" />
                  </div>
                  <span className="oa-skeleton block h-4 w-3/4 rounded" />
                  <span className="oa-skeleton block h-3.5 w-5/6 rounded" />
                  <span className="oa-skeleton block h-14 w-full rounded-lg" />
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-[#DCE4F0] bg-white px-4 py-10 text-center text-xs text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <div className="font-semibold text-slate-700">{hasFilters ? '暂无符合条件的采购合同' : '暂无采购合同'}</div>
            {hasFilters && (
              <button type="button" onClick={resetFilters} className="oa-btn-subtle mt-3 min-h-10 text-xs">
                重置筛选条件
              </button>
            )}
            </div>
          )
        ) : (
          isMobile && filtered.map((row) => {
            const paid = row.receivedAmount ?? 0;
            const payPct = row.amount
              ? Math.min(100, Math.round((paid / row.amount) * 100))
              : 0;
            const inbound = getInboundSummary(row);
            const ownerDisplay = safePurchaseOwner(row.owner);
            const expiryHint = getExpiryHint(row.expiryDate, (row.amount || 0) > paid && row.status !== '已完成');

            return (
              <article
                key={row.id}
                onClick={() => openPurchaseDrawer(row)}
                className="cursor-pointer rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:bg-[#FAFBFD]"
              >
                {/* 顶行：上游原厂 VendorLogo + 状态与 ERP 徽标（双行拆分避免供应商名截断） */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <VendorLogo brand={row.brand || ''} size="sm" variant="pill" className="shrink-0" />
                  <div className="flex shrink-0 items-center gap-1.5">
                    <StatusBadge value={row.status} />
                    {erpEnabled && row.erpSynced && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        ERP
                      </span>
                    )}
                  </div>
                </div>

                {/* 供应商全称 + 合同标题 + 单号与关联销单 */}
                <div className="mt-2 truncate text-[13.5px] font-semibold text-slate-900">
                  {row.customer}
                </div>
                <div className="mt-1 line-clamp-2 text-[12px] leading-snug text-slate-600">
                  {row.title}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {orderCode(row.code)}
                  {row.linkedContractCode && (
                    <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#1D46B8]">
                      销 {row.linkedContractCode.slice(-4)}
                    </span>
                  )}
                  <span className="ml-auto text-[10.5px] tabular-nums text-slate-400">
                    {formatContractDate(row.date, 'iso', '-')}
                  </span>
                </div>

                {/* 中区 3 格核心数据微条（采购额 / 到货入库 / 付款核销） */}
                <div className="mt-3 grid grid-cols-3 divide-x divide-[#E8EEF5] rounded-lg bg-[#F8FAFC] px-2 py-2">
                  <div className="min-w-0 pr-2">
                    <div className="text-[10px] font-medium text-slate-400">采购含税额</div>
                    <div className="mt-1 truncate text-[13px] font-bold tabular-nums text-slate-900">
                      {canUnmaskAmount ? (
                        (row.amount || 0) < 10000 ? `¥${(row.amount || 0).toLocaleString('zh-CN')}` : `¥${((row.amount || 0) / 10000).toFixed(1)}万`
                      ) : (
                        <span className="inline-flex items-center gap-0.5 font-mono text-[11.5px] font-medium text-slate-400">
                          <Lock className="h-3 w-3 shrink-0" />
                          **.*万
                        </span>
                      )}
                    </div>
                    <div className={`mt-0.5 truncate text-[10px] tabular-nums ${expiryHint.tone}`}>
                      {expiryHint.text}
                    </div>
                  </div>

                  <div className="min-w-0 px-2">
                    <div className="flex items-center justify-between gap-1 text-[10px] font-medium text-slate-400">
                      <span className="truncate">到货入库</span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-600">
                        {inbound.pct}%
                      </span>
                    </div>
                    <div
                      className={`mt-1 truncate text-[11.5px] font-semibold tabular-nums ${
                        inbound.done
                          ? 'text-[#0F8A5F]'
                          : inbound.partial
                          ? 'text-[#0E7490]'
                          : 'text-slate-600'
                      }`}
                    >
                      {inbound.label}
                    </div>
                    <div className="mt-1.5 h-[4px] w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          inbound.pct >= 100 ? 'bg-[#0F8A5F]' : 'bg-[#0E7490]'
                        }`}
                        style={{ width: `${inbound.pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="min-w-0 pl-2">
                    <div className="flex items-center justify-between gap-1 text-[10px] font-medium text-slate-400">
                      <span className="truncate">付款进度</span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-600">
                        {canUnmaskAmount ? `${payPct}%` : '—'}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-[11.5px] font-semibold tabular-nums text-slate-800">
                      {canUnmaskAmount && paid < 10000 ? displayAmount(paid).value : maskMoneyText(paid, canUnmaskAmount, 'wan')}
                    </div>
                    <div className="mt-1.5 h-[4px] w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          payPct >= 100 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                        }`}
                        style={{ width: `${canUnmaskAmount ? payPct : 0}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* 底行：责任人与操作热区（>= 40px） */}
                <div
                  className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <AvatarChip name={ownerDisplay} showName size="sm" />
                    {inbound.snTotal > 0 && (
                      <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#0F8A5F]">
                        {inbound.snTotal} 台
                      </span>
                    )}
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    {erpEnabled && !row.erpSynced && (
                      API_MODE === 'remote' ? (
                        <span className="text-[11px] font-medium text-[#B45309]">ERP 待同步</span>
                      ) : (
                        <button type="button" onClick={() => syncContractToErp(row.id, 'purchaseContracts')}
                          className="oa-btn-ghost min-h-9 px-2.5 text-xs">推 ERP</button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() => openPurchaseDrawer(row)}
                      className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#B6CEFE] bg-[#EEF3FF] px-3.5 text-xs font-semibold text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF] transition hover:bg-[#DCE7FE] active:scale-[0.99]"
                    >
                      <span>{action}</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}

        {/* 移动端列表汇总底栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5 text-xs text-slate-500 tabular-nums">
          <span>
            共 <strong className="font-semibold text-slate-900">{filtered.length}</strong> 单
          </span>
          <div className="flex items-center gap-3">
            <span>
              总额{' '}
              <strong className="font-semibold text-[#2356D8]">
                {canUnmaskAmount ? totalPurchase.value + totalPurchase.unit : maskMoneyText(metrics.totalAmt, canUnmaskAmount, 'wan')}
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              付款率{' '}
              <strong className="font-semibold text-[#0F8A5F]">
                {canUnmaskAmount ? `${metrics.payRate}%` : '—'}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* 平板（768/1024 零溢出分层列）与桌面端（>=1280px 完整 7 列） */}
      <DataTableCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-0 xl:min-w-[940px] text-xs">
            <thead>
              <tr>
                <SortableTh
                  label={isDesktop ? '采购合同与关联销单' : '采购合同'}
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-3.5 pr-2 xl:pl-4"
                />
                <th className="whitespace-nowrap px-2 py-2.5 xl:px-2.5">原厂 / 供应商</th>
                <SortableTh
                  label="采购含税额"
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className="px-2 xl:pl-2.5 xl:pr-5"
                />
                <th className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell">入库进度</th>
                <th className="whitespace-nowrap px-2 py-2.5 xl:px-2.5">付款进度</th>
                <th className="whitespace-nowrap px-2 py-2.5 xl:px-2.5">状态</th>
                <th className="whitespace-nowrap py-2.5 pl-1.5 pr-3.5 text-right xl:pl-2 xl:pr-4">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                API_MODE === 'remote' && remotePurchases === null ? (
                  <TableSkeletonRows cols={7} rows={6} />
                ) : (
                  <TableEmptyState
                    colSpan={7}
                    title={hasFilters ? '暂无符合条件的采购合同' : '暂无采购合同'}
                    onReset={hasFilters ? resetFilters : undefined}
                  />
                )
              ) : (
                !isMobile && filtered.map((row) => {
                  const paid = row.receivedAmount ?? 0;
                  const payPct = row.amount
                    ? Math.min(100, Math.round((paid / row.amount) * 100))
                    : 0;
                  const inbound = getInboundSummary(row);
                  const ownerDisplay = safePurchaseOwner(row.owner);
                  const expiryHint = getExpiryHint(row.expiryDate, (row.amount || 0) > paid && row.status !== '已完成');

                  return (
                    <tr
                      key={row.id}
                      onClick={() => openPurchaseDrawer(row)}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[144px] py-2.5 pl-3 pr-1.5 lg:max-w-[180px] xl:max-w-[245px] xl:pl-4 xl:pr-2">
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          className="block max-w-full truncate rounded text-left text-[13px] font-semibold text-slate-900 group-hover:text-[#2356D8] focus-visible:text-[#2356D8]"
                          title={row.title}
                        >
                          {row.title}
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {orderCode(row.code)}
                          {row.linkedContractCode && (
                            <span className="hidden shrink-0 whitespace-nowrap rounded bg-[#EEF3FF] px-1 py-0.5 font-mono text-[10px] font-medium text-[#1D46B8] lg:inline-flex">
                              销 {row.linkedContractCode.slice(-4)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="max-w-[122px] px-1.5 py-2.5 lg:max-w-[155px] xl:max-w-[225px] xl:px-2.5">
                        {/* 平板 768/1024 上下分行防止供应商名重度截断；1440 保持原有同排布局 */}
                        <div className="flex flex-col gap-1 xl:block">
                          <div className="flex items-center gap-1.5">
                            <VendorLogo
                              brand={row.brand || ''}
                              size="xs"
                              variant="pill"
                              className="hidden shrink-0 xl:inline-flex"
                            />
                            <span className="truncate font-medium text-slate-800" title={row.customer}>
                              {row.customer}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 xl:mt-1">
                            <VendorLogo
                              brand={row.brand || ''}
                              size="xs"
                              variant="pill"
                              className="shrink-0 xl:hidden"
                            />
                            <AvatarChip name={ownerDisplay} showName size="sm" />
                          </div>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-1.5 py-2.5 text-right xl:pl-2.5 xl:pr-5">
                        {canUnmaskAmount ? (
                          (row.amount || 0) < 10000 ? (
                            <AmountCell value={row.amount || 0} decimals={2} />
                          ) : (
                            <AmountCell value={(row.amount || 0) / 10000} unit="万" decimals={1} />
                          )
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

                      <td className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell">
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

                      <td className="whitespace-nowrap px-1.5 py-2.5 xl:px-2.5">
                        <div className="min-w-[80px] lg:min-w-[88px] xl:min-w-[104px]">
                          <div className="flex items-baseline justify-between gap-1 font-semibold tabular-nums text-slate-800">
                            <span>{canUnmaskAmount && paid < 10000 ? displayAmount(paid).value : maskMoneyText(paid, canUnmaskAmount, 'wan')}</span>
                            {canUnmaskAmount && (
                              <span className="text-[10.5px] font-normal text-slate-400">
                                {payPct}%
                              </span>
                            )}
                          </div>
                          {canUnmaskAmount && (
                            <div className="mt-1">
                              <ProgressBar
                                value={payPct}
                                showLabel={false}
                                widthClass="w-[80px] lg:w-[88px] xl:w-[104px]"
                                tone={payPct >= 100 ? 'emerald' : 'brand'}
                              />
                            </div>
                          )}
                          <div className={`mt-1 truncate text-[10.5px] tabular-nums xl:text-[11px] ${expiryHint.tone}`}>
                            {expiryHint.text}
                          </div>
                        </div>
                      </td>

                      <td
                        className="whitespace-nowrap px-1.5 py-2.5 xl:px-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-col items-start gap-1 xl:flex-row xl:items-center xl:gap-1.5">
                          <StatusBadge value={row.status} />
                          <div className="flex items-center gap-1">
                            {erpEnabled &&
                              (row.erpSynced ? (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                                  <CheckCircle2 className="h-2.5 w-2.5" />
                                  ERP
                                </span>
                            ) : API_MODE === 'remote' ? (
                              <span className="text-[11px] font-medium text-[#B45309]">ERP 待同步</span>
                            ) : (
                              <button type="button" onClick={() => syncContractToErp(row.id, 'purchaseContracts')}
                                className="min-h-7 rounded-lg px-2 text-[11px] font-medium text-[#2356D8] hover:bg-[#EEF3FF]">推 ERP</button>
                              ))}
                            <span className="text-[10px] font-medium tabular-nums text-slate-500 xl:hidden">
                              {inbound.label}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td
                        className="whitespace-nowrap py-2.5 pl-1 pr-3 text-right xl:pl-2 xl:pr-4"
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
              value: canUnmaskAmount ? totalPurchase.value + totalPurchase.unit : maskMoneyText(metrics.totalAmt, canUnmaskAmount, 'wan'),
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
        allowFullscreen={!isCompact}
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
        headerExtra={
          !isMobile && activeRow && erpEnabled && API_MODE !== 'remote' ? (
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
              <div className="flex w-full flex-col gap-2 pb-[env(safe-area-inset-bottom)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <span className="truncate text-[11.5px] text-slate-500 sm:text-xs">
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
                      className="oa-btn-brand min-h-[40px] w-full justify-center text-xs sm:min-h-0 sm:w-auto"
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
                      className="oa-btn-brand min-h-[40px] w-full justify-center text-xs sm:min-h-0 sm:w-auto"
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
                    className="oa-btn-brand min-h-[40px] w-full justify-center text-xs sm:min-h-0 sm:w-auto"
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
            <div className="space-y-3 text-xs sm:space-y-4">
              {/* 单层清爽采购顶栏 + 履约阶段进度轨（零套盒） */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="flex flex-col gap-2.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5 sm:py-4">
                  <div className="flex shrink-0 items-center gap-3 sm:gap-3.5 sm:pr-5">
                    {canUnmaskAmount && <RingGauge
                      value={payPct}
                      size={isMobile ? 48 : 64}
                      strokeWidth={isMobile ? 5 : 6}
                      color={payPct >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel="已付款"
                    />}
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">采购含税总额</div>
                      <div className="mt-0.5 text-[15px] font-bold tabular-nums text-slate-900 sm:text-base">
                        {maskMoneyText(activeRow.amount, canUnmaskAmount, 'yuan')}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] tabular-nums text-slate-500">
                        <span>进项收票 {maskMoneyText(activeInvoiced, canUnmaskAmount, 'yuan')}</span>
                        {erpEnabled && API_MODE !== 'remote' && (
                          <button
                            type="button"
                            onClick={() => syncContractToErp(activeRow.id, 'purchaseContracts')}
                            className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] sm:hidden"
                          >
                            <RefreshCw className="h-2.5 w-2.5" />
                            {activeRow.erpSynced ? '重推 ERP' : '同步 ERP'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-3 border-t border-[#EDF2F7] pt-3 sm:grid-cols-4 sm:gap-x-5 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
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

                <div className="border-t border-[#EDF2F7] bg-[#F8FAFD]/85">
                  <DrawerStepRail
                    steps={PURCHASE_STAGES.map((s) => ({ key: s, label: s }))}
                    currentIndex={getStageIndex(activeRow)}
                    completedAll={activeRow.status === '已完成'}
                    locked={['已作废', '已取消', '已驳回', '已撤回'].includes(activeRow.status)}
                    className="!rounded-none !border-0 !bg-transparent !px-2 !py-3 !shadow-none sm:!px-4 sm:!py-4 [&>div>div:first-child]:!left-[calc(100%/12)] [&>div>div:first-child]:!right-[calc(100%/12)] [&_button]:px-0.5 [&_span.h-7]:h-6 [&_span.h-7]:w-6 sm:[&_span.h-7]:h-7 sm:[&_span.h-7]:w-7 [&_span.mt-2]:mt-1.5 [&_span.mt-2]:text-[10.5px] sm:[&_span.mt-2]:text-[11.5px]"
                  />
                </div>
              </div>

              <DrawerSection noPadding>
                <div className="relative border-b border-[#EDF2F7] bg-[#F8FAFD]">
                  <div role="group" aria-label="采购履约明细" className="flex items-center gap-1 overflow-x-auto p-2">
                    {visibleTabs.map((t, index) => {
                      const active = detailTab === t.id;
                      return (
                        <button
                          key={t.id}
                          ref={active ? activeTabBtnRef : undefined}
                          aria-pressed={active}
                          onKeyDown={(event) => {
                            if (event.altKey || event.ctrlKey || event.metaKey) return;
                            const n = visibleTabs.length;
                            const positions: Record<string, number> = { Home: 0, End: n - 1, ArrowLeft: (index + n - 1) % n, ArrowRight: (index + 1) % n };
                            const next = positions[event.key];
                            if (typeof next !== 'number') return;
                            event.preventDefault();
                            setDetailTab(visibleTabs[next].id);
                            event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus({ preventScroll: true });
                          }}
                          type="button"
                          onClick={() => setDetailTab(t.id)}
                          className={`relative min-h-[34px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] sm:min-h-8 sm:px-3 ${
                            active ? 'text-white' : 'text-slate-600 hover:bg-white hover:text-[#1D46B8]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="pc-drawer-tab"
                              transition={{ duration: 0.2, ease: EASE_OUT }}
                              className="absolute inset-0 rounded-lg bg-[#2356D8] shadow-sm"
                            />
                          )}
                          <span className="relative z-10">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="p-3.5 sm:p-5">
                  {detailState === 'failed' ? (
                    <div role="alert" className="mb-3 flex items-center justify-between gap-2 text-slate-600">
                      采购明细加载失败
                      <button type="button" className="oa-btn-subtle min-h-8" onClick={() => setDetailRetry((v) => v + 1)}>重试</button>
                    </div>
                  ) : detailState === 'loading' ? (
                    <div role="status" className="mb-3 flex items-center gap-2 text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin" />正在加载采购明细
                    </div>
                  ) : null}
                  {!approved && ['payment', 'invoice', 'return'].includes(detailTab) && (
                    <div className="mb-3 flex items-center gap-1.5 text-[#B45309]">
                      <Lock className="h-3.5 w-3.5" />采购审批通过后可办理
                    </div>
                  )}
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={detailTab}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2, ease: EASE_OUT }}
                    >
                      {detailTab === 'main' && (
                        <div className="grid grid-cols-2 gap-x-5 gap-y-3.5 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-4">
                          {[
                            {
                              label: '采购单号',
                              value: orderCode(activeRow.code),
                            },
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
                            { label: '上游供应商', value: activeRow.customer, spanFullMobile: true },
                            ...(() => {
                              const matchedSup = supplierMaster.find(
                                (s) =>
                                  s.name === activeRow.customer ||
                                  activeRow.customer.includes(s.name) ||
                                  s.name.includes(activeRow.customer)
                              );
                              return matchedSup
                                ? [
                                    {
                                      label: '供应商对公账户',
                                      value: (
                                        <span className="font-mono text-[11.5px] tabular-nums">
                                          {matchedSup.bank} · {matchedSup.account}
                                        </span>
                                      ),
                                      spanFullMobile: true,
                                    },
                                  ]
                                : [];
                            })(),
                            {
                              label: '关联销售合同',
                              value: linkedSales
                                ? `${linkedSales.code} · ${linkedSales.customer}`
                                : activeRow.linkedContractCode || '未绑定',
                              spanFullMobile: true,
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
                              spanFullMobile: true,
                            },
                          ].map((it) => (
                            <div
                              key={it.label}
                              className={`min-w-0 border-b border-[#EDF2F7] pb-2.5 sm:border-b-0 sm:pb-0 ${
                                it.spanFullMobile ? 'col-span-2 sm:col-span-1' : ''
                              }`}
                            >
                              <div className="text-[11px] font-medium text-slate-400">
                                {it.label}
                              </div>
                              <div className="mt-1 break-words text-xs font-semibold text-slate-900">
                                {it.value}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {detailTab === 'payment' &&
                        (!canUnmaskAmount ? (
                          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                              <Lock className="h-4 w-4" />
                            </span>
                            <div className="font-semibold text-slate-700">供应商付款底价已隐藏</div>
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
                                    className="min-h-[32px] rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8] hover:bg-[#DCE7FE] sm:min-h-0"
                                  >
                                    50% 到货款
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPayAmount(String(activeUnpaid))}
                                    className="min-h-[32px] rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F] hover:bg-emerald-100 sm:min-h-0"
                                  >
                                    全额结清
                                  </button>
                                </div>
                              )}
                            </div>

                            {activeUnpaid > 0 ? (
                              <>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                  <div className="sm:col-span-4">
                                    <label className="mb-0.5 block text-[11px] font-medium text-slate-500 sm:hidden">
                                      本次付款金额（元）
                                    </label>
                                    <input
                                      aria-label="付款金额（元）"
                                      step="0.01"
                                      inputMode="decimal"
                                      disabled={submittingPay}
                                      aria-invalid={Boolean(payValidation && !payValidation.ok)}
                                      type="number"
                                      min={0}
                                      value={payAmount}
                                      onChange={(e) => setPayAmount(e.target.value)}
                                      placeholder={`最高可付 ¥${activeUnpaid.toLocaleString('zh-CN')}`}
                                      className={`oa-input h-9 py-1 text-[13px] tabular-nums sm:h-8 sm:text-xs ${
                                        payValidation && !payValidation.ok
                                          ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                          : ''
                                      }`}
                                    />
                                  </div>
                                  <div className="sm:col-span-3">
                                    <label className="mb-0.5 block text-[11px] font-medium text-slate-500 sm:hidden">
                                      银行回单流水号
                                    </label>
                                    <input aria-label="银行回单流水号"
                                      value={payBankNo}
                                      onChange={(e) => setPayBankNo(e.target.value)}
                                      placeholder="银行回单流水号"
                                      className="oa-input h-9 py-1 font-mono text-[13px] sm:h-8 sm:text-xs"
                                    />
                                  </div>
                                  <div className="sm:col-span-3">
                                    <label className="mb-0.5 block text-[11px] font-medium text-slate-500 sm:hidden">
                                      付款摘要
                                    </label>
                                    <input aria-label="付款摘要"
                                      value={payRemark}
                                      onChange={(e) => setPayRemark(e.target.value)}
                                      placeholder="付款摘要"
                                      className="oa-input h-9 py-1 text-[13px] sm:h-8 sm:text-xs"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    disabled={
                                      !approved || submittingPay ||
                                      !payAmount.trim() ||
                                      Boolean(payValidation && !payValidation.ok)
                                    }
                                    onClick={handleSubmitPayment}
                                    className="oa-btn-brand h-9 justify-center active:scale-[0.98] sm:col-span-2 sm:h-8"
                                  >
                                    {submittingPay && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>{submittingPay ? '付款中' : '确认付款'}</span>
                                  </button>
                                </div>

                                {payValidation && !payValidation.ok && (
                                  <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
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

                                {/* 同品牌原厂返点券直接抵扣货款 */}
                                {matchingVouchers.length > 0 && (
                                  <div className="rounded-xl border border-[#C7D8FE] bg-[#F8FAFF] p-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#1D46B8]">
                                        <Ticket className="h-3.5 w-3.5 shrink-0" />
                                        {activeRow.brand && <VendorLogo brand={activeRow.brand} size="xs" variant="pill" />}
                                        <span>返点券抵扣货款</span>
                                      </span>
                                      <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600 ring-1 ring-[#DCE7FE]">
                                        可用 {matchingVouchers.length} 张
                                      </span>
                                    </div>
                                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-12">
                                      <select aria-label="可用返点券"
                                        value={selectedVoucherId}
                                        onChange={(e) => {
                                          const vid = e.target.value;
                                          setSelectedVoucherId(vid);
                                          const found = matchingVouchers.find((v) => v.id === vid);
                                          if (found) {
                                            setRebateDeductAmt(
                                              String(Math.min(found.remainingAmount, activeUnpaid))
                                            );
                                          } else {
                                            setRebateDeductAmt('');
                                          }
                                        }}
                                        className="oa-input h-8 text-xs sm:col-span-6"
                                      >
                                        <option value="">选择同品牌返点券...</option>
                                        {matchingVouchers.map((v) => (
                                          <option key={v.id} value={v.id}>
                                            {v.voucherNo}（余额 ¥{v.remainingAmount.toLocaleString('zh-CN')}）
                                          </option>
                                        ))}
                                      </select>
                                      <input
                                        aria-label="本次抵扣金额（元）"
                                        step="0.01"
                                        inputMode="decimal"
                                        disabled={applyingRebate}
                                        type="number"
                                        min={0}
                                        value={rebateDeductAmt}
                                        onChange={(e) => setRebateDeductAmt(e.target.value)}
                                        placeholder="本次抵扣金额（元）"
                                        className="oa-input h-8 text-xs tabular-nums sm:col-span-3"
                                      />
                                      <button
                                        type="button"
                                        disabled={!approved || applyingRebate || !selectedVoucherId || !rebateDeductAmt.trim()}
                                        onClick={() => void handleApplyRebateVoucher()}
                                        className="oa-btn-brand h-8 justify-center text-xs sm:col-span-3"
                                      >
                                        {applyingRebate && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                        返点抵扣核销
                                      </button>
                                    </div>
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
                            <div className="font-semibold text-slate-700">进项发票金额已隐藏</div>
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
                                    aria-label="进项票金额（元）"
                                    step="0.01"
                                    inputMode="decimal"
                                    disabled={saving}
                                    aria-invalid={Boolean(invValidation && !invValidation.ok)}
                                    type="number"
                                    min={0}
                                    value={invAmount}
                                    onChange={(e) => setInvAmount(e.target.value)}
                                    placeholder={`最高可录 ¥${activeRemainInv.toLocaleString('zh-CN')}`}
                                    className={`oa-input h-10 py-1 text-[13px] tabular-nums sm:col-span-4 sm:h-8 sm:text-xs ${
                                      invValidation && !invValidation.ok
                                        ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                        : ''
                                    }`}
                                  />
                                  <input aria-label="进项专票号码"
                                    value={invCode}
                                    onChange={(e) => setInvCode(e.target.value)}
                                    placeholder="进项专票号码"
                                    className="oa-input h-10 py-1 font-mono text-[13px] sm:col-span-3 sm:h-8 sm:text-xs"
                                  />
                                  <input
                                    type="number" min={0} max={100} step="0.01"
                                    aria-label="进项税率（%）"
                                    value={invTaxRate}
                                    onChange={e => setInvTaxRate(e.target.value)}
                                    placeholder="税率（%）"
                                    className="oa-input h-10 py-1 text-[13px] tabular-nums sm:col-span-3 sm:h-8 sm:text-xs"
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      !approved || saving || !invAmount.trim() || !invTaxRate.trim() ||
                                      Number(invTaxRate) < 0 || Number(invTaxRate) > 100 ||
                                      Boolean(invValidation && !invValidation.ok)
                                    }
                                    onClick={handleSubmitInputInvoice}
                                    className="oa-btn-brand h-10 justify-center active:scale-[0.98] sm:col-span-2 sm:h-8"
                                  >
                                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                    <span>{saving ? '登记中' : '登记进项票'}</span>
                                  </button>
                                  <input aria-label="进项票备注"
                                    value={invRemark}
                                    onChange={e => setInvRemark(e.target.value)}
                                    placeholder="进项票备注"
                                    className="oa-input h-10 py-1 text-[13px] sm:col-span-12 sm:h-8 sm:text-xs"
                                  />
                                </div>

                                {invTaxRate.trim() && (Number(invTaxRate) < 0 || Number(invTaxRate) > 100) && (
                                  <div role="alert" className="text-xs text-[#DC2626]">进项税率应在 0% 至 100% 之间</div>
                                )}
                                {invValidation && !invValidation.ok && (
                                  <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
                                    <span className="inline-flex items-center gap-1.5">
                                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                      {invValidation.message}
                                    </span>
                                    {invValidation.excess > 0 && (
                                      <button
                                        type="button"
                                        onClick={() => setInvAmount(String(activeRemainInv))}
                                        className="rounded bg-white px-2 py-1 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 hover:bg-rose-100/50"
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

                            <div className="space-y-2 border-t border-[#EDF2F7] pt-3 sm:space-y-0 sm:divide-y sm:divide-[#EDF2F7] sm:pt-0">
                              {invoiceRecs.length === 0 ? (
                                <div className="py-5 text-center text-slate-400">暂无进项票记录</div>
                              ) : (
                                invoiceRecs.map((r) => (
                                  <div
                                    key={r.id}
                                    className="rounded-lg bg-[#F8FAFC] p-3 sm:flex sm:items-center sm:justify-between sm:gap-2 sm:rounded-none sm:bg-transparent sm:p-0 sm:py-2.5"
                                  >
                                    <div className="flex items-start justify-between gap-2 sm:block sm:min-w-0">
                                      <span className="break-all font-mono font-semibold text-[#1D46B8]">
                                        {r.code}
                                      </span>
                                      <span className="shrink-0 font-bold tabular-nums text-[#0F8A5F] sm:hidden">
                                        ¥{(r.amount || 0).toLocaleString('zh-CN')}
                                      </span>
                                      <span className="hidden text-slate-600 sm:ml-2 sm:inline">{r.remark}</span>
                                    </div>
                                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-500 sm:mt-0 sm:shrink-0 sm:gap-3">
                                      <span className="break-words text-slate-600 sm:hidden">{r.remark}</span>
                                      <span className="hidden font-bold tabular-nums text-[#0F8A5F] sm:inline">
                                        ¥{(r.amount || 0).toLocaleString('zh-CN')}
                                      </span>
                                      <span className="shrink-0 tabular-nums text-slate-400">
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
                          {API_MODE === 'remote' && activeRow.status !== '待入库' && (
                            <div className="flex items-center gap-1.5 text-xs text-slate-600">
                              <Lock className="h-3.5 w-3.5" />仅待入库的采购单可登记入库
                            </div>
                          )}
                          <SnBarcodeScannerInput
                            contractId={activeRow.id}
                            value={inboundSns}
                            onChange={setInboundSns}
                            disabled={saving || (API_MODE === 'remote' && activeRow.status !== '待入库')}
                            compact
                          />
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <div className="sm:col-span-3">
                              <Select
                                aria-label="入库仓库"
                                size="small"
                                className="oa-antd-select-xs w-full"
                                value={warehouse}
                                onChange={setWarehouse}
                                options={WAREHOUSE_OPTIONS.map((wh) => ({ value: wh, label: wh }))}
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <Select
                                aria-label="质保年限"
                                size="small"
                                className="oa-antd-select-xs w-full tabular-nums"
                                value={inboundWarrantyYears}
                                onChange={(yr) => setInboundWarrantyYears(Number(yr))}
                                options={WARRANTY_YEAR_OPTIONS.map((yr) => ({
                                  value: yr,
                                  label: `质保 ${yr} 年`,
                                }))}
                              />
                            </div>
                            <input aria-label="库位与验货备注"
                              value={inboundRemark}
                              onChange={(e) => setInboundRemark(e.target.value)}
                              placeholder="库位 / 验货备注（选填）"
                              className="oa-input h-10 py-1 text-[13px] sm:col-span-4 sm:h-8 sm:text-xs"
                            />
                            <button
                              type="button"
                              disabled={saving || inboundSns.length === 0 || (API_MODE === 'remote' && activeRow.status !== '待入库')}
                              onClick={handleSubmitInbound}
                              className="oa-btn-brand h-10 justify-center active:scale-[0.98] sm:col-span-2 sm:h-8"
                            >
                              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              <span>登记入库</span>
                            </button>
                          </div>

                          <div className="space-y-2 border-t border-[#EDF2F7] pt-3 sm:space-y-0 sm:divide-y sm:divide-[#EDF2F7] sm:pt-0">
                            {inboundRecs.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无入库单记录</div>
                            ) : (
                              inboundRecs.map((r) => (
                                <div
                                  key={r.id}
                                  className="rounded-lg bg-[#F8FAFC] p-3 sm:rounded-none sm:bg-transparent sm:p-0 sm:py-2.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="break-all font-mono font-semibold text-[#1D46B8]">
                                      {r.code}
                                    </span>
                                    <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                                      {formatContractDate(r.date, 'iso', '-')} · {r.operator}
                                    </span>
                                  </div>
                                  <div className="mt-1 break-words text-slate-600">{r.remark}</div>
                                  {r.snCodes && r.snCodes.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                      {r.snCodes.map((sn) => (
                                        <span
                                          key={sn}
                                          className="break-all rounded bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200"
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
                          {API_MODE === 'remote' && activeRow.status !== '待出库' && (
                            <div className="flex items-center gap-1.5 text-xs text-slate-600">
                              <Lock className="h-3.5 w-3.5" />仅待出库的采购单可登记出库
                            </div>
                          )}
                          <SnBarcodeScannerInput
                            contractId={activeRow.id}
                            value={outboundSns}
                            onChange={setOutboundSns}
                            disabled={saving || (API_MODE === 'remote' && activeRow.status !== '待出库')}
                            compact
                            placeholder="出库设备 SN 码（扫码枪连扫或粘贴）"
                          />
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <div className="sm:col-span-3">
                              <Select
                                aria-label="维保年限"
                                size="small"
                                className="oa-antd-select-xs w-full tabular-nums"
                                value={outWarrantyYears}
                                onChange={(yr) => setOutWarrantyYears(Number(yr))}
                                options={WARRANTY_YEAR_OPTIONS.map((yr) => ({
                                  value: yr,
                                  label: `维保 ${yr} 年`,
                                }))}
                              />
                            </div>
                            <input aria-label="发运说明与物流单号"
                              value={outRemark}
                              onChange={(e) => setOutRemark(e.target.value)}
                              placeholder="调拨发运说明 / 物流单号"
                              className="oa-input h-10 py-1 text-[13px] sm:col-span-7 sm:h-8 sm:text-xs"
                            />
                            <button
                              type="button"
                              disabled={saving || outboundSns.length === 0 || (API_MODE === 'remote' && activeRow.status !== '待出库')}
                              onClick={handleSubmitOutbound}
                              className="oa-btn-brand h-10 justify-center active:scale-[0.98] sm:col-span-2 sm:h-8"
                            >
                              {saving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <PackageMinus className="h-3.5 w-3.5" />
                              )}
                              <span>登记出库</span>
                            </button>
                          </div>

                          <div className="space-y-2 border-t border-[#EDF2F7] pt-3 sm:space-y-0 sm:divide-y sm:divide-[#EDF2F7] sm:pt-0">
                            {outboundRecs.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无出库单记录</div>
                            ) : (
                              outboundRecs.map((r) => (
                                <div
                                  key={r.id}
                                  className="rounded-lg bg-[#F8FAFC] p-3 sm:rounded-none sm:bg-transparent sm:p-0 sm:py-2.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="break-all font-mono font-semibold text-[#1D46B8]">
                                      {r.code}
                                    </span>
                                    <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
                                      {formatContractDate(r.date, 'iso', '-')} · {r.operator}
                                    </span>
                                  </div>
                                  <div className="mt-1 break-words text-slate-600">{r.remark}</div>
                                  {r.snCodes && r.snCodes.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                                      {r.snCodes.map((sn) => (
                                        <span
                                          key={sn}
                                          className="break-all rounded bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]"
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
                              aria-label="退货冲红金额（元）"
                              step="0.01"
                              inputMode="decimal"
                              type="number"
                              min={0}
                              disabled={!canUnmaskAmount}
                              value={returnAmount}
                              onChange={(e) => setReturnAmount(e.target.value)}
                              placeholder={canUnmaskAmount ? '退货冲红金额' : '底价权限受限'}
                              className={`oa-input h-10 py-1 text-[13px] tabular-nums disabled:bg-slate-100 sm:col-span-4 sm:h-8 sm:text-xs ${
                                returnExceedsTotal
                                  ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                  : ''
                              }`}
                            />
                            <input aria-label="采购退还原因"
                              value={returnRemark}
                              onChange={(e) => setReturnRemark(e.target.value)}
                              placeholder="DOA 换货或采购退还原因"
                              className="oa-input h-10 py-1 text-[13px] sm:col-span-5 sm:h-8 sm:text-xs"
                            />
                            <button
                              type="button"
                              disabled={
                                !canUnmaskAmount ||
                                !approved || saving || Number(returnAmount) <= 0 ||
                                returnExceedsTotal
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
                              className="oa-btn-ghost h-10 justify-center border-rose-200 text-[#BE123C] hover:bg-rose-50/50 active:scale-[0.98] sm:col-span-3 sm:h-8"
                            >
                              {saving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              <span>{saving ? '登记中' : '登记采购退还'}</span>
                            </button>
                          </div>

                          {returnExceedsTotal && (
                            <div role="alert" className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              退还金额不能超过采购总额 ¥{(activeRow.amount || 0).toLocaleString('zh-CN')}
                            </div>
                          )}

                          <div className="space-y-2 border-t border-[#EDF2F7] pt-3 sm:space-y-0 sm:divide-y sm:divide-[#EDF2F7] sm:pt-0">
                            {returnRecs.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无采购退还记录</div>
                            ) : (
                              returnRecs.map((r) => (
                                <div
                                  key={r.id}
                                  className="rounded-lg bg-[#F8FAFC] p-3 sm:flex sm:items-center sm:justify-between sm:gap-2 sm:rounded-none sm:bg-transparent sm:p-0 sm:py-2.5"
                                >
                                  <div className="flex items-start justify-between gap-2 sm:block sm:min-w-0">
                                    <span className="break-all font-mono font-semibold text-[#BE123C]">
                                      {r.code}
                                    </span>
                                    <span className="shrink-0 font-semibold tabular-nums text-[#BE123C] sm:hidden">
                                      {maskMoneyText(r.amount, canUnmaskAmount, 'yuan')}
                                    </span>
                                    <span className="hidden text-slate-600 sm:ml-2 sm:inline">{r.remark}</span>
                                  </div>
                                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] sm:mt-0 sm:shrink-0">
                                    <span className="break-words text-slate-600 sm:hidden">{r.remark}</span>
                                    <span className="hidden font-semibold tabular-nums text-[#BE123C] sm:inline">
                                      {maskMoneyText(r.amount, canUnmaskAmount, 'yuan')} · {formatContractDate(r.date, 'iso', '-')}
                                    </span>
                                    <span className="shrink-0 tabular-nums text-slate-400 sm:hidden">
                                      {formatContractDate(r.date, 'iso', '-')}
                                    </span>
                                  </div>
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
      <VendorRebateAndCreditDrawer
        open={rebateDrawerOpen}
        onClose={() => setRebateDrawerOpen(false)}
        initialTab="credit"
        canUnmaskAmount={canUnmaskAmount}
        onDataChanged={() => setReloadSeq((n) => n + 1)}
      />
    </PageShell>
  );
};
