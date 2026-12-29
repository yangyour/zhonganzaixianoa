import { useSearchParams } from 'react-router-dom';
import { VerificationHistory } from '@/components/commerce/VerificationHistory';
import { ContractApprovalModal } from '@/components/commerce/ContractApprovalModal';
import { CommerceAnalyticsBoardPanel } from '@/components/commerce/CommerceAnalyticsBoardPanel';
import { ContractFulfillmentModePanel } from '@/components/commerce/ContractFulfillmentModePanel';
import { SplitPurchaseOrdersModal } from '@/components/commerce/SplitPurchaseOrdersModal';
import { NonStandardContractPanel } from '@/components/commerce/NonStandardContractPanel';
import { TrueMarginWaterfallCard } from '@/components/commerce/TrueMarginWaterfallCard';
import { ContractMilestoneRail } from '@/components/commerce/ContractMilestoneRail';
import { SnBarcodeScannerInput } from '@/components/commerce/SnBarcodeScannerInput';
import {
  deriveContractLineItems,
  FULFILLMENT_MODE_META,
  resolveContractProfile,
  type FulfillmentMode,
} from '@/services/api/commerceUpgrade.api';
import { generateIdempotencyKey, saleApproved } from '@/services/api/commerce.api';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  FileCheck2,
  FileSignature,
  FileText,
  Layers,
  Loader2,
  Lock,
  MapPin,
  PackageCheck,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { useViewport } from '@/hooks/useViewport';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import { VendorLogo } from '@/components/common/VendorLogo';
import { Drawer, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { StandardContractPreviewModal } from '@/components/commerce/StandardContractPreviewModal';
import { PriceApprovalDecisionPanel } from '@/components/workflow/PriceApprovalDecisionPanel';
import { CategoryBar, RingGauge } from '@/components/ui/DataVizKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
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
  CONTRACT_STAGE_NODES,
  createInboundOrder,
  createInvoice,
  createReceiptVerification,
  createSalesContractReturn,
  enrichSalesContractRow,
  extractRemoteSealSnapshot,
  formatContractDate,
  getPersistedSealSnapshot,
  getSalesContractFulfillment,
  getVisibleContractTabs,
  listSalesContractItems,
  listSalesContractReturns,
  listSalesContracts,
  maskMoneyText,
  parseSnCodes,
  urgeContractNode,
  validateInvoiceAmount,
  validateReceiptAmount,
  type CashFlowRecord,
  type ContractSealSnapshot,
  type ContractStageNode,
  type ContractSubTab,
  type NormalizedSalesContractRow,
  type SalesContractFulfillmentAggregate,
  type SalesContractProductItem,
  type SalesContractReturnRecord,
} from '@/services/api/commerce.api';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { API_MODE } from '@/services/http';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { ContractExecRecord, HubRow } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const WAREHOUSE_OPTIONS = ['深圳总部主仓', '华东分仓', '项目直发仓'] as const;
const INVOICE_TYPE_OPTIONS = ['数电专票 13%', '数电专票 6%', '电子普票'] as const;
const KPI_TILE_CLS =
  'min-w-0 !px-2.5 !py-2 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5 [&_.oa-metric-val]:!text-[18.5px] sm:[&_.oa-metric-val]:!text-[22px] xl:[&_.oa-metric-val]:!text-[25px]';

function mergeExecRecords(
  localList: ContractExecRecord[],
  remoteList?: ContractExecRecord[]
): ContractExecRecord[] {
  if (!remoteList || remoteList.length === 0) return localList;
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

function isAlertContractRow(row: HubRow): boolean {
  const ext = row as NormalizedSalesContractRow;
  return (
    row.subGroup === '7天临期/超期预警' ||
    row.subGroup === '7天临期与超期预警' ||
    Boolean(ext.warning)
  );
}

function isCreditContractRow(row: HubRow): boolean {
  const ext = row as NormalizedSalesContractRow;
  return (
    row.subGroup === '账期合同' ||
    (typeof ext.paymentTermDays === 'number' && ext.paymentTermDays > 0) ||
    isAlertContractRow(row)
  );
}

export const SalesContractBoardPage: React.FC<{
  financeTab?: 'payment' | 'invoice';
  onSwitchInvoice?: () => void;
}> = ({ financeTab, onSwitchInvoice }) => {
  const action = financeTab === 'invoice' ? '销项开票' : financeTab ? '收款核销' : '履约';
  const { isMobile, isCompact, isDesktop } = useViewport();
  const [loadError, setLoadError] = useState('');
  const {
    user,
    genericData,
    getVisibleHubRows,
    openStartWorkflow,
    updateHubRow,
    recordContractPayment,
    addContractExecRecord,
    addCustomerAsset,
    syncContractToErp,
    isFeatureEnabled,
    hasPermission,
    pushToast,
  } = useOAStore();

  const storeContracts = useMemo(
    () => getVisibleHubRows('salesContracts'),
    [getVisibleHubRows]
  );
  const purchases = useMemo(
    () => getVisibleHubRows('purchaseContracts'),
    [getVisibleHubRows]
  );

  const channelEnabled = isFeatureEnabled('basics.channel');
  const purchaseEnabled = isFeatureEnabled('commerce.purchase');
  const financeEnabled = isFeatureEnabled('commerce.finance');
  const deliveryEnabled = isFeatureEnabled('consign.pmpDelivery');
  const erpEnabled = isFeatureEnabled('integration.erpFinance');
  const canUnmaskAmount = hasPermission('field:unmaskAmount');
  const canDownload = hasPermission('data:download');

  // 严格按 FeatureGate 动态裁剪 9 联页签
  const visibleTabs = useMemo(
    () => getVisibleContractTabs(isFeatureEnabled),
    [isFeatureEnabled]
  );

  const [searchParams] = useSearchParams();
  const resolveBoardView = (v: string | null): 'orders' | 'items' | 'abnormal' | 'board' =>
    v === 'items' || v === 'abnormal' || v === 'board' ? v : 'orders';
  const [boardView, setBoardView] = useState<'orders' | 'items' | 'abnormal' | 'board'>(() =>
    resolveBoardView(searchParams.get('view'))
  );
  const [channelFilter, setChannelFilter] = useState<string>('全部');
  const [d08Version, setD08Version] = useState(0);
  const [reviewContract, setReviewContract] = useState<HubRow | null>(null);
  const [productItemsList, setProductItemsList] = useState<SalesContractProductItem[]>([]);
  const [contractReturns, setContractReturns] = useState<SalesContractReturnRecord[]>([]);
  const [returnProductInput, setReturnProductInput] = useState('');
  const [returnQtyInput, setReturnQtyInput] = useState('1');
  const [returnSnInput, setReturnSnInput] = useState('');

  const [topTab, setTopTab] = useState<'总览' | '账期合同' | '7天临期/超期预警'>('总览');
  const [stageNodeFilter, setStageNodeFilter] = useState<string>('全部');
  const [bizFilter, setBizFilter] = useState<'全部' | '自产' | '过单'>('全部');
  const [erpFilter, setErpFilter] = useState<'全部' | '已同步' | '待同步'>('全部');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [mobileChecklistOpen, setMobileChecklistOpen] = useState(false);
  const [showFinanceSummary, setShowFinanceSummary] = useState(false);
  const [keyword, setKeyword] = useState(searchParams.get('q') || '');
  useEffect(() => {
    const query = searchParams.get('q');
    if (query !== null) setKeyword(query);
    const viewParam = searchParams.get('view');
    if (viewParam) setBoardView(resolveBoardView(viewParam));
  }, [searchParams]);
  const debouncedKeyword = useDebouncedValue(keyword, 220);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<ContractSubTab>('main');
  const [previewContractId, setPreviewContractId] = useState<string | null>(null);
  const activeTabBtnRef = useRef<HTMLButtonElement | null>(null);

  // 远程数据源与防风暴刷新版本号
  const [remoteContracts, setRemoteContracts] = useState<HubRow[] | null>(null);
  const [remoteStageCounts, setRemoteStageCounts] = useState<Record<
    string,
    { count: number; amount: number }
  > | null>(null);
  const [remoteTabCounts, setRemoteTabCounts] = useState<{
    all: number;
    credit: number;
    alert: number;
  } | null>(null);
  const [remoteQueryActive, setRemoteQueryActive] = useState(false);
  const [approval, setApproval] = useState<{ purchase: boolean; sale?: HubRow } | null>(null);
  const [splitModalOpen, setSplitModalOpen] = useState(false);
  const [profileVersion, setProfileVersion] = useState(0);
  const [milestoneReloadSeq, setMilestoneReloadSeq] = useState(0);
  const [saving, setSaving] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);

  // 收款核销
  const payInputRef = useRef<HTMLInputElement | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payBankNo, setPayBankNo] = useState('');
  const [payRemark, setPayRemark] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  // 入库 / 出库（含 SN 与维保年限）
  const [inboundWarehouse, setInboundWarehouse] = useState<string>(WAREHOUSE_OPTIONS[0]);
  const [stockOrderId, setStockOrderId] = useState('');
  const [inboundSns, setInboundSns] = useState<string[]>([]);
  const [execRemarkInput, setExecRemarkInput] = useState('');
  const [submittingExec, setSubmittingExec] = useState(false);

  // 开票 / 退还
  const [invoiceAmountInput, setInvoiceAmountInput] = useState('');
  const [invoiceType, setInvoiceType] = useState<string>(INVOICE_TYPE_OPTIONS[0]);
  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceRemarkInput, setInvoiceRemarkInput] = useState('');
  const [returnAmountInput, setReturnAmountInput] = useState('');
  const [returnRemarkInput, setReturnRemarkInput] = useState('');
  const [addressDraft, setAddressDraft] = useState('');

  // 催办反馈与合同聚合缓存
  const [urgedMap, setUrgedMap] = useState<Record<string, string>>({});
  const [contractCashFlows, setContractCashFlows] = useState<CashFlowRecord[]>([]);
  const [remoteFulfillment, setRemoteFulfillment] =
    useState<SalesContractFulfillmentAggregate | null>(null);
  const [signedOverrides, setSignedOverrides] = useState<Record<string, ContractSealSnapshot>>({});

  const rawContracts = API_MODE === 'remote' ? remoteContracts ?? [] : storeContracts;
  const contracts = useMemo(
    () => rawContracts.map((r) => enrichSalesContractRow(r)),
    [rawContracts, d08Version]
  );
  const channelOptions = useMemo(() => {
    const map = new Map<string, string>();
    contracts.forEach((c) => {
      if (c.channelId && c.channelName) map.set(c.channelId, c.channelName);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ value: id, label: name }));
  }, [contracts]);
  const abnormalCount = useMemo(() => contracts.filter((c) => c.isAbnormal).length, [contracts]);
  const totalProductItemsCount = useMemo(
    () => contracts.reduce((s, c) => s + (c.productItems?.length || 1), 0),
    [contracts]
  );

  useEffect(() => {
    if (boardView !== 'items') return;
    const controller = new AbortController();
    void listSalesContractItems(
      { channelId: channelFilter, keyword: debouncedKeyword },
      contracts,
      controller.signal
    )
      .then((res) => {
        if (!controller.signal.aborted) setProductItemsList(res.data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [boardView, channelFilter, debouncedKeyword, contracts, d08Version]);

  useEffect(() => {
    if (!activeId || detailTab !== 'return') return;
    const controller = new AbortController();
    void listSalesContractReturns(activeId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setContractReturns(res.data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [activeId, detailTab, d08Version]);

  // 使用 ref 持有非原始类型降级上下文，严禁将每次渲染新建的数组/函数放入 useEffect 依赖
  const storeContractsRef = useRef(storeContracts);
  storeContractsRef.current = storeContracts;
  const contractsRef = useRef(contracts);
  contractsRef.current = contracts;
  const purchasesRef = useRef(purchases);
  purchasesRef.current = purchases;
  const cashFlowRowsRef = useRef(genericData.lx_receipt_list);
  cashFlowRowsRef.current = genericData.lx_receipt_list;
  const isFeatureEnabledRef = useRef(isFeatureEnabled);
  isFeatureEnabledRef.current = isFeatureEnabled;

  const currentUserId = user?.id ?? '';
  const effectiveErpFilter = erpEnabled ? erpFilter : '全部';

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    setLoadError('');
    const controller = new AbortController();
    const trimmedKeyword = debouncedKeyword.trim();
    const isUnfilteredOverview =
      boardView === 'orders' &&
      channelFilter === '全部' &&
      topTab === '总览' &&
      stageNodeFilter === '全部' &&
      bizFilter === '全部' &&
      effectiveErpFilter === '全部' &&
      trimmedKeyword === '';

    void (async () => {
      try {
        const res = await listSalesContracts(
          {
            tab: boardView,
            channelId: channelFilter !== '全部' ? channelFilter : undefined,
            isAbnormal: boardView === 'abnormal' ? true : undefined,
            subGroup: topTab,
            stageNode: stageNodeFilter,
            businessType: bizFilter,
            erpStatus: effectiveErpFilter,
            keyword: trimmedKeyword || undefined,
            page: 1,
            pageSize: 200,
            allPages: true,
          },
          storeContractsRef.current,
          controller.signal
        );
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          const items = Array.isArray(res.data.items) ? res.data.items : [];
          setRemoteContracts(items);
          setRemoteStageCounts(res.data.stageCounts);
          setRemoteQueryActive(true);
          if (isUnfilteredOverview) {
            let credit = 0;
            let alert = 0;
            items.forEach((r) => {
              if (isCreditContractRow(r)) credit += 1;
              if (isAlertContractRow(r)) alert += 1;
            });
            setRemoteTabCounts({ all: items.length, credit, alert });
          }
        } else {
          setRemoteContracts(null);
          setRemoteStageCounts(null);
          setRemoteQueryActive(false);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setRemoteContracts([]);
          setRemoteStageCounts(null);
          setRemoteTabCounts(null);
          setLoadError(error instanceof Error && error.message.includes('403')
            ? '当前账号无法查看该台账' : '销售合同加载失败');
        }
      }
    })();

    return () => controller.abort();
  }, [
    currentUserId,
    boardView,
    channelFilter,
    topTab,
    stageNodeFilter,
    bizFilter,
    effectiveErpFilter,
    debouncedKeyword,
    reloadSeq,
  ]);

  // 抽屉内 9 页签切换时自动将激活页签居中滑入视口
  useEffect(() => {
    if (!activeId) return;
    const id = window.requestAnimationFrame(() => {
      activeTabBtnRef.current?.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    });
    return () => window.cancelAnimationFrame(id);
  }, [detailTab, activeId]);

  const activeMobileFilterCount =
    (bizFilter !== '全部' ? 1 : 0) +
    (erpEnabled && erpFilter !== '全部' ? 1 : 0) +
    (stageNodeFilter !== '全部' ? 1 : 0);

  // 纯派生计算电子签章快照，避免 effect 触发额外重渲染
  const sealMap = useMemo(() => {
    const next: Record<string, ContractSealSnapshot | null> = {};
    contracts.forEach((c) => {
      next[c.id] =
        signedOverrides[c.id] || getPersistedSealSnapshot(c.id) || extractRemoteSealSnapshot(c);
    });
    return next;
  }, [contracts, signedOverrides]);

  const tabCounts = useMemo(() => {
    if (remoteQueryActive && remoteTabCounts) {
      return remoteTabCounts;
    }
    let credit = 0;
    let alert = 0;
    contracts.forEach((r) => {
      if (isCreditContractRow(r)) credit += 1;
      if (isAlertContractRow(r)) alert += 1;
    });
    return { all: contracts.length, credit, alert };
  }, [contracts, remoteQueryActive, remoteTabCounts]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = remoteQueryActive
      ? contracts.filter((row) => {
          if (boardView === 'abnormal' && !row.isAbnormal) return false;
          if (channelFilter !== '全部' && row.channelId !== channelFilter) return false;
          return true;
        })
      : contracts.filter((row) => {
          if (boardView === 'abnormal' && !row.isAbnormal) return false;
          if (channelFilter !== '全部' && row.channelId !== channelFilter) return false;
          if (topTab === '账期合同' && !isCreditContractRow(row)) return false;
          if (topTab === '7天临期/超期预警' && !isAlertContractRow(row)) return false;
          const node = row.contractStageNode || (row.status === '已完成' ? '已完成' : '待采购');
          if (stageNodeFilter !== '全部' && node !== stageNodeFilter) return false;
          if (bizFilter !== '全部' && (row.businessType || '自产') !== bizFilter) return false;
          if (erpEnabled && erpFilter === '已同步' && !(row.erpSynced && row.financeSynced)) {
            return false;
          }
          if (erpEnabled && erpFilter === '待同步' && row.erpSynced && row.financeSynced) {
            return false;
          }
          if (kw) {
            return (
              row.title.toLowerCase().includes(kw) ||
              row.customer.toLowerCase().includes(kw) ||
              (row.channelName || '').toLowerCase().includes(kw) ||
              row.code.toLowerCase().includes(kw) ||
              (row.brand || '').toLowerCase().includes(kw) ||
              (row.linkedPurchaseCode || '').toLowerCase().includes(kw)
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
  }, [
    contracts,
    remoteQueryActive,
    boardView,
    channelFilter,
    topTab,
    stageNodeFilter,
    bizFilter,
    erpFilter,
    erpEnabled,
    keyword,
    sortState,
  ]);

  const metrics = useMemo(() => {
    const totalSales = filtered.reduce((s, r) => s + (r.amount || 0), 0);
    const withCost = filtered.filter(r => r.purchaseAmount != null);
    const totalPurchase = withCost.reduce((sum, r) => sum + Math.round(r.purchaseAmount! * 100), 0) / 100;
    const totalReceived = filtered.reduce((s, r) => s + (r.receivedAmount || 0), 0);
    const unreceived = Math.max(0, totalSales - totalReceived);
    const collectionRate = totalSales > 0 ? Math.round((totalReceived / totalSales) * 100) : 0;
    const syncedCount = filtered.filter((r) => r.erpSynced && r.financeSynced).length;
    const doneCount = filtered.filter(
      (r) => r.contractStageNode === '已完成' || r.status === '已完成'
    ).length;
    const sealedCount = filtered.filter((r) => Boolean(sealMap[r.id])).length;
    return {
      totalSales,
      totalPurchase,
      costCount: withCost.length,
      totalReceived,
      unreceived,
      collectionRate,
      syncedCount,
      doneCount,
      sealedCount,
    };
  }, [filtered, sealMap]);

  const structStats = useMemo(() => {
    const total = Math.max(1, filtered.length);
    const invoicedTotal = filtered.reduce((s, r) => s + (r.invoiceAmount || 0), 0);
    const selfCnt = filtered.filter((r) => (r.businessType || '自产') === '自产').length;
    const creditCnt = filtered.filter((r) => isCreditContractRow(r)).length;
    const ourSvcCnt = filtered.filter((r) => (r.serviceType || '我司服务') === '我司服务').length;
    return {
      invoicedTotal,
      unInvoicedTotal: Math.max(0, metrics.totalSales - invoicedTotal),
      selfPct: Math.round((selfCnt / total) * 100),
      passPct: 100 - Math.round((selfCnt / total) * 100),
      creditPct: Math.round((creditCnt / total) * 100),
      normalPayPct: 100 - Math.round((creditCnt / total) * 100),
      ourSvcPct: Math.round((ourSvcCnt / total) * 100),
      otherSvcPct: 100 - Math.round((ourSvcCnt / total) * 100),
    };
  }, [filtered, metrics.totalSales]);

  const stageCounts = useMemo(() => {
    if (remoteQueryActive && remoteStageCounts) {
      return remoteStageCounts;
    }
    const map: Record<string, { count: number; amount: number }> = {};
    CONTRACT_STAGE_NODES.forEach((n) => {
      map[n.key] = { count: 0, amount: 0 };
    });
    contracts.forEach((c) => {
      const node = c.contractStageNode || (c.status === '已完成' ? '已完成' : '待采购');
      if (map[node]) {
        map[node].count += 1;
        map[node].amount += c.amount || 0;
      }
    });
    return map;
  }, [contracts, remoteQueryActive, remoteStageCounts]);

  const activeContract = useMemo<NormalizedSalesContractRow | null>(
    () =>
      contracts.find((c) => c.id === activeId) ||
      (remoteFulfillment?.contract && remoteFulfillment.contract.id === activeId
        ? enrichSalesContractRow(remoteFulfillment.contract)
        : null),
    [contracts, activeId, remoteFulfillment]
  );

  const previewContract = useMemo(
    () =>
      previewContractId
        ? contracts.find((c) => c.id === previewContractId) ||
          (activeContract?.id === previewContractId ? activeContract : null)
        : null,
    [previewContractId, contracts, activeContract]
  );

  const activeContractId = activeContract?.id ?? null;
  const activeContractCode = activeContract?.code ?? '';

  // 打开抽屉时按合同 ID 单次拉取聚合履约与银行流水（严禁将非稳定数组/函数放入依赖）
  useEffect(() => {
    if (!activeContractId) {
      setContractCashFlows([]);
      setRemoteFulfillment(null);
      return;
    }
    const controller = new AbortController();
    void (async () => {
      try {
        const fulfillRes = await getSalesContractFulfillment(
            activeContractId,
            {
              salesContracts: contractsRef.current,
              purchaseContracts: purchasesRef.current,
              cashFlowRows: cashFlowRowsRef.current,
              isFeatureEnabled: isFeatureEnabledRef.current,
            },
            controller.signal
        );
        if (controller.signal.aborted) return;
        if (fulfillRes.source === 'remote') {
          setRemoteFulfillment(fulfillRes.data);
        } else {
          setRemoteFulfillment(null);
        }
        setContractCashFlows(fulfillRes.data.cashFlows.filter(flow => flow.credit > 0));
      } catch {
        if (!controller.signal.aborted) {
          setRemoteFulfillment(null);
          setContractCashFlows([]);
          pushToast('履约明细加载失败', 'error');
        }
      }
    })();
    return () => controller.abort();
  }, [activeContractId, activeContractCode, reloadSeq]);

  // 套餐裁剪后智能计算下一个有效推进节点，确保精简套餐下合同可顺畅流转至完成态
  const getNextStageNode = (row: HubRow): (typeof CONTRACT_STAGE_NODES)[number] | null => {
    const curNode = row.contractStageNode || '待审批';
    const curIdx = CONTRACT_STAGE_NODES.findIndex((n) => n.key === curNode);
    if (curIdx < 0 || curIdx >= CONTRACT_STAGE_NODES.length - 1) return null;

    const isStageActive = (key: ContractStageNode): boolean => {
      if (key === '待采购' || key === '待入库' || key === '待出库') return purchaseEnabled;
      if (key === '待交付') return deliveryEnabled;
      if (key === '待核销') return financeEnabled;
      return true;
    };

    for (let i = curIdx + 1; i < CONTRACT_STAGE_NODES.length; i += 1) {
      if (isStageActive(CONTRACT_STAGE_NODES[i].key)) {
        return CONTRACT_STAGE_NODES[i];
      }
    }
    return CONTRACT_STAGE_NODES[CONTRACT_STAGE_NODES.length - 1];
  };

  const advanceContractNode = (row: HubRow) => {
    const next = getNextStageNode(row);
    if (!next) return;
    updateHubRow('salesContracts', row.id, {
      contractStageNode: next.key,
      progress: next.pct,
      status: next.key === '已完成' ? '已完成' : '进行中',
    });
    pushToast(`${row.code} 已推进至「${next.label}」`, 'success');
  };

  const launchContractWorkflow = (templateCode: string, row?: HubRow) => {
    if (templateCode === 'wf_sales_contract' || templateCode === 'wf_purchase_contract') {
      setApproval({ purchase: templateCode === 'wf_purchase_contract', sale: row });
      return;
    }
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === templateCode) || WORKFLOW_TEMPLATES[0];
    openStartWorkflow(
      tpl,
      row
        ? {
            title: row.title,
            customerName: row.customer,
            amount: row.amount,
            remark: `关联销售合同：${row.code}`,
          }
        : undefined
    );
  };

  const handleUrgeNode = async (contract: HubRow, nodeLabel: string, targetOwner: string) => {
    const key = `${contract.id}:${nodeLabel}`;
    try {
      const res = await urgeContractNode(contract.id, nodeLabel, {
        contractCode: contract.code,
        targetOwner,
        channel: 'wecom',
      });
      setUrgedMap((prev) => ({
        ...prev,
        [key]: String(res.data.sentAt || '').slice(11, 16) || '刚刚',
      }));
      pushToast(res.data.message, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '催办发送失败', 'error');
    }
  };

  const openContractDrawer = (row: HubRow, initialTab: ContractSubTab = 'main') => {
    setRemoteFulfillment(null);
    setContractCashFlows([]);
    setMobileChecklistOpen(false);
    setActiveId(row.id);
    setDetailTab(visibleTabs.some((t) => t.id === initialTab) ? initialTab : 'main');
    setPayAmount('');
    setPayBankNo('');
    setPayRemark('');
    setStockOrderId('');
    setInboundSns([]);
    setExecRemarkInput('');
    setInvoiceAmountInput('');
    setInvoiceNo('');
    setInvoiceRemarkInput('');
    setReturnProductInput('');
    setReturnQtyInput('1');
    setReturnSnInput('');
    setReturnAmountInput('');
    setReturnRemarkInput('');
    setAddressDraft('');
  };

  const approved = API_MODE !== 'remote' || Boolean(activeContract && saleApproved(activeContract));
  const activeReceived = activeContract?.receivedAmount || 0;
  const activeRemaining = activeContract
    ? Math.max(0, Number(((activeContract.amount || 0) - activeReceived).toFixed(2)))
    : 0;
  const activeInvoiced = activeContract?.invoiceAmount || 0;
  const activeRemainInvoice = activeContract
    ? Math.max(0, Number(((activeContract.amount || 0) - activeInvoiced).toFixed(2)))
    : 0;
  const activeNodeIdx = activeContract
    ? CONTRACT_STAGE_NODES.findIndex((n) => n.key === (activeContract.contractStageNode || '待审批'))
    : 0;
  const linkedPurchase = activeContract
    ? remoteFulfillment?.linkedPurchase ||
      (API_MODE !== 'remote' && purchases.find(
        (p) =>
          (activeContract.linkedPurchaseCode && p.code === activeContract.linkedPurchaseCode) ||
          p.linkedContractCode === activeContract.code
      )) ||
      null
    : null;
  const activeProfile = useMemo(
    () => resolveContractProfile(activeContract),
    [activeContract, profileVersion]
  );
  const activeLineItems = useMemo(
    () =>
      activeContract
        ? deriveContractLineItems(
            activeContract,
            remoteFulfillment?.items as Array<Record<string, unknown>> | undefined
          )
        : [],
    [activeContract, remoteFulfillment?.items, profileVersion]
  );
  const expectedOutboundQty = useMemo(
    () => activeLineItems.reduce((sum, it) => sum + Math.max(0, it.qty - it.deliveredQty), 0),
    [activeLineItems]
  );
  const baseOrders = remoteFulfillment?.purchaseOrders ?? (linkedPurchase ? [linkedPurchase] : []);
  const orders = useMemo(() => {
    if (API_MODE === 'remote') return baseOrders;
    const seen = new Set(baseOrders.map((o) => o.code));
    const extras = (activeProfile.splitOrders || []).filter((o) => !seen.has(o.code));
    return [...extras, ...baseOrders];
  }, [baseOrders, activeProfile.splitOrders]);
  const mode = activeProfile.fulfillmentMode;
  const detailTabs = visibleTabs.filter(t =>
    !(t.id === 'inbound' && mode !== 'warehouse') &&
    !(t.id === 'purchase' && (mode === 'software_license' || mode === 'pure_service'))
  );
  if (mode === 'software_license' && !detailTabs.some(t => t.id === 'outbound')) {
    detailTabs.push({ id: 'outbound', label: '软件授权' });
  }
  useEffect(() => {
    if (!detailTabs.some(t => t.id === detailTab)) setDetailTab('main');
  }, [visibleTabs, mode, detailTab]);
  const eligibleOrders = orders.filter(order => order.status === (detailTab === 'inbound' || mode === 'direct_ship' ? '待入库' : '待出库'));
  const selectedOrder = eligibleOrders.length === 1 ? eligibleOrders[0] : eligibleOrders.find(o => o.id === stockOrderId);
  const orderPicker = API_MODE === 'remote' && eligibleOrders.length > 0 && (
    <Select
      aria-label="采购订单"
      size="small"
      showSearch
      optionFilterProp="label"
      className="oa-antd-select-xs w-full"
      placeholder="选择采购订单"
      value={selectedOrder?.id || undefined}
      onChange={(val) => { setStockOrderId(val || ''); setInboundSns([]); }}
      options={eligibleOrders.map((order) => ({
        value: order.id,
        label: `${order.code} · ${order.customer}`,
      }))}
    />
  );
  const activeSeal = activeContract
    ? sealMap[activeContract.id] || remoteFulfillment?.sealedSnapshot || null
    : null;

  // 实时收款核销超额校验
  const verificationKey = useMemo(() => generateIdempotencyKey('verify'), [activeId, payAmount, payBankNo, payRemark]);
  const invoiceKey = useMemo(() => generateIdempotencyKey('invoice'), [activeId, invoiceAmountInput, invoiceType, invoiceNo, invoiceRemarkInput]);
  const payValidation = useMemo(() => {
    if (!activeContract || payAmount.trim() === '') return null;
    return validateReceiptAmount(Number(payAmount), activeContract.amount || 0, activeReceived);
  }, [activeContract, payAmount, activeReceived]);

  // 实时销项开票超额校验
  const invoiceValidation = useMemo(() => {
    if (!activeContract || invoiceAmountInput.trim() === '') return null;
    return validateInvoiceAmount(
      Number(invoiceAmountInput),
      activeContract.amount || 0,
      activeInvoiced
    );
  }, [activeContract, invoiceAmountInput, activeInvoiced]);

  // 实时退还金额校验
  const returnExceedsTotal = useMemo(() => {
    if (!activeContract || returnAmountInput.trim() === '') return false;
    return Number(returnAmountInput) > (activeContract.amount || 0);
  }, [activeContract, returnAmountInput]);

  // 动态按套餐裁剪履约动作清单（已做 / 未做）
  const activeChecklist = useMemo(() => {
    if (!activeContract) return [];
    const execs = activeContract.contractExecRecords || [];
    const items = [
      {
        key: 'purchase',
        label: '下发采购',
        done: Boolean(activeContract.linkedPurchaseCode) || activeNodeIdx >= 2,
        owner: '采购商务',
        enabled: purchaseEnabled,
      },
      {
        key: 'inbound',
        label: '到货入库',
        done:
          activeNodeIdx >= 3 ||
          execs.some((r) => r.kind === 'inbound') ||
          Boolean(remoteFulfillment?.inboundRecords?.length),
        owner: '仓储物流',
        enabled: purchaseEnabled,
      },
      {
        key: 'outbound',
        label: '出库发运',
        done:
          activeNodeIdx >= 4 ||
          execs.some((r) => r.kind === 'outbound') ||
          Boolean(remoteFulfillment?.outboundRecords?.length),
        owner: '仓储物流',
        enabled: purchaseEnabled,
      },
      {
        key: 'delivery',
        label: '交付签收',
        done: activeNodeIdx >= 5,
        owner: '售后交付',
        enabled: deliveryEnabled,
      },
      {
        key: 'invoice',
        label: '专票开具',
        done: (activeContract.invoiceAmount || 0) >= (activeContract.amount || 1) * 0.9,
        owner: '财务开票',
        enabled: financeEnabled,
      },
      {
        key: 'payment',
        label: '尾款核销',
        done: activeRemaining === 0 && (activeContract.amount || 0) > 0,
        owner: activeContract.owner,
        enabled: financeEnabled,
      },
    ];
    return items.filter(item => item.enabled).map(item => API_MODE === 'remote'
      ? { ...item, done: !!remoteFulfillment?.checklist.find(check => check.key === item.key)?.done }
      : item);
  }, [
    activeContract,
    activeNodeIdx,
    activeRemaining,
    purchaseEnabled,
    deliveryEnabled,
    financeEnabled,
    remoteFulfillment,
  ]);

  const handleSubmitReceipt = async () => {
    if (!activeContract) return;
    const amt = Number(payAmount);
    const check = validateReceiptAmount(amt, activeContract.amount || 0, activeReceived);
    if (!check.ok) {
      pushToast(check.message || '核销金额校验未通过', 'warning');
      return;
    }
    setSubmittingPay(true);
    try {
      const remarkText = [payBankNo.trim(), payRemark.trim()].filter(Boolean).join(' · ');
      await createReceiptVerification({
        contractId: activeContract.id,
        contractCode: activeContract.code,
        customerName: activeContract.customer,
        contractTotalAmount: activeContract.amount || 0,
        currentReceivedAmount: activeReceived,
        amount: amt,
        idempotencyKey: verificationKey,
        bankFlowNo: payBankNo.trim(),
        remark: payRemark.trim(),
        operator: user?.name,
      });
      const ok = API_MODE !== 'remote' && recordContractPayment(activeContract.id, amt, remarkText);
      if (ok || API_MODE === 'remote') {
        setPayAmount('');
        setPayBankNo('');
        setPayRemark('');
        setMilestoneReloadSeq((n) => n + 1);
        if (API_MODE === 'remote') {
          pushToast('收款已核销', 'success');
          setReloadSeq((n) => n + 1);
        }
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '收款核销失败', 'warning');
    } finally {
      setSubmittingPay(false);
    }
  };

  const handleSubmitInbound = async () => {
    if (!activeContract) return;
    if (inboundSns.length === 0) {
      pushToast('请扫码或录入至少一条设备 SN 码', 'warning');
      return;
    }
    setSubmittingExec(true);
    try {
      const res = await createInboundOrder({
        contractId: activeContract.id,
        hub: 'salesContracts',
        contractCode: activeContract.code,
        customerName: activeContract.customer,
        brand: activeContract.brand,
        purchaseOrderId: selectedOrder?.id,
        productName: selectedOrder?.title || activeContract.title,
        warehouse: inboundWarehouse,
        snCodes: inboundSns,
        remark: execRemarkInput,
        operator: user?.name,
      });
      if (API_MODE !== 'remote') addContractExecRecord('salesContracts', activeContract.id, {
        kind: 'inbound',
        code: res.data.record.code,
        date: res.data.record.date,
        snCodes: res.data.record.snCodes,
        remark: res.data.record.remark,
      });
      setInboundSns([]);
      setExecRemarkInput('');
      if (API_MODE === 'remote') {
        pushToast('已登记', 'success');
        setReloadSeq((n) => n + 1);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '入库登记失败', 'error');
    } finally {
      setSubmittingExec(false);
    }
  };

  const handleSubmitInvoice = async () => {
    if (!activeContract) return;
    const amt = Number(invoiceAmountInput);
    const check = validateInvoiceAmount(amt, activeContract.amount || 0, activeInvoiced);
    if (!check.ok) {
      pushToast(check.message || '开票金额校验未通过', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await createInvoice({
        idempotencyKey: invoiceKey,
        contractId: activeContract.id,
        hub: 'salesContracts',
        contractCode: activeContract.code,
        contractTotalAmount: activeContract.amount || 0,
        currentInvoicedAmount: activeInvoiced,
        amount: amt,
        invoiceType,
        invoiceNo: invoiceNo.trim(),
        remark: invoiceRemarkInput,
        operator: user?.name,
      });
      if (API_MODE !== 'remote') addContractExecRecord('salesContracts', activeContract.id, {
        kind: 'invoice',
        code: res.data.record.code,
        date: res.data.record.date,
        amount: amt,
        remark: res.data.record.remark,
      });
      setInvoiceAmountInput('');
      setInvoiceNo('');
      setInvoiceRemarkInput('');
      if (API_MODE === 'remote') {
        pushToast('已登记', 'success');
        setReloadSeq((n) => n + 1);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '开票登记失败', 'warning');
    } finally {
      setSaving(false);
    }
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

  return (
    <PageShell>
      {/* 顶部 4 栏经营指标带与 7 节点进度条（商务看板模式下收起，避免与看板 5 指标带重复堆叠） */}
      {boardView !== 'board' && (
      <>
      <MetricBand
        cols={4}
        className="px-3 py-2 sm:px-4 sm:py-3 lg:px-6 [&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4"
      >
        <MetricTile
          label="销售合同总额"
          value={`¥${(metrics.totalSales / 10000).toFixed(1)}`}
          unit="万"
          subLabel={`共 ${filtered.length} 份合同`}
          icon={<FileSignature className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
          className={KPI_TILE_CLS}
        />
        {purchaseEnabled ? (
          <MetricTile
            label="关联采购成本"
            value={canUnmaskAmount ? (metrics.costCount ? '¥' + (metrics.totalPurchase / 10000).toFixed(1) : '—') : '¥ **.*'}
            unit={canUnmaskAmount && metrics.costCount ? '万' : undefined}
            subLabel={canUnmaskAmount
              ? (metrics.costCount ? '已计入 ' + metrics.costCount + '/' + filtered.length + ' 份合同' : '暂无已审批采购')
              : '底价已隐藏'}
            icon={canUnmaskAmount ? <ShoppingCart className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            tone="amber"
            className={KPI_TILE_CLS}
          />
        ) : (
          <MetricTile
            label="合同履约完成率"
            value={`${filtered.length ? Math.round((metrics.doneCount / filtered.length) * 100) : 0}%`}
            subLabel={`已完成 ${metrics.doneCount}/${filtered.length} 份`}
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
            progress={filtered.length ? Math.round((metrics.doneCount / filtered.length) * 100) : 0}
            className={KPI_TILE_CLS}
          />
        )}
        {financeEnabled ? (
          <MetricTile
            label="已核销回款"
            value={`¥${(metrics.totalReceived / 10000).toFixed(1)}`}
            unit="万"
            subLabel={`待收 ¥${(metrics.unreceived / 10000).toFixed(1)}万`}
            icon={<Wallet className="h-3.5 w-3.5" />}
            tone="emerald"
            progress={metrics.collectionRate}
            className={KPI_TILE_CLS}
          />
        ) : (
          <MetricTile
            label="电子用印归档"
            value={`${metrics.sealedCount}/${filtered.length}`}
            unit="份"
            subLabel="已加盖电子章"
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            tone="brand"
            className={KPI_TILE_CLS}
          />
        )}
        {erpEnabled ? (
          <MetricTile
            label="ERP / 财务同步"
            value={`${metrics.syncedCount}/${filtered.length}`}
            unit="份"
            subLabel="已同步至财务系统"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            tone="brand"
            className={KPI_TILE_CLS}
          />
        ) : (
          <MetricTile
            label="临期与超期预警"
            value={tabCounts.alert}
            unit="份"
            subLabel={tabCounts.alert > 0 ? '点击查看预警合同' : '当前履约正常'}
            icon={<AlertCircle className="h-3.5 w-3.5" />}
            tone={tabCounts.alert > 0 ? 'rose' : 'emerald'}
            highlight={tabCounts.alert > 0}
            active={topTab === '7天临期/超期预警'}
            onClick={() => setTopTab('7天临期/超期预警')}
            className={KPI_TILE_CLS}
          />
        )}
      </MetricBand>

      {/* 在途订单 7 节点进度条（<1280px 单行横滑胶囊条配右缘渐隐，>=1280px 7 列铺满） */}
      <div className="px-3 pb-2 sm:px-4 sm:pb-3 lg:px-6">
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-3 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:px-4 sm:py-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs sm:mb-3">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <TrendingUp className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>在途订单 7 节点进度</span>
              {stageNodeFilter !== '全部' && (
                <button
                  type="button"
                  onClick={() => setStageNodeFilter('全部')}
                  className="ax-filter-chip py-0.5 text-[11px]"
                >
                  {stageNodeFilter} · 清除
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowFinanceSummary((v) => !v)}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-[#EEF3FF] hover:text-[#2356D8] sm:min-h-0"
            >
              <span>{showFinanceSummary ? '收起资金与结构' : '资金与结构'}</span>
              <ChevronDown
                className={`h-3 w-3 transition-transform duration-200 ${
                  showFinanceSummary ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>

          {/* 展开区：单层分割线结构，杜绝容器套容器 */}
          <AnimatePresence initial={false}>
            {showFinanceSummary && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: EASE_OUT }}
                className="overflow-hidden"
              >
                <div className="mb-3.5 grid grid-cols-1 gap-4 border-y border-[#EDF2F7] py-3 text-xs lg:grid-cols-12">
                  {financeEnabled && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 lg:col-span-7">
                      {[
                        { label: '签约总额', val: `¥${(metrics.totalSales / 10000).toFixed(1)}万`, cls: 'text-slate-900' },
                        { label: '累计已收', val: `¥${(metrics.totalReceived / 10000).toFixed(1)}万`, cls: 'text-[#0F8A5F]' },
                        { label: '待收尾款', val: `¥${(metrics.unreceived / 10000).toFixed(1)}万`, cls: 'text-[#DC2626]' },
                        { label: '累计开票', val: `¥${(structStats.invoicedTotal / 10000).toFixed(1)}万`, cls: 'text-[#2356D8]' },
                        { label: '待开票额', val: `¥${(structStats.unInvoicedTotal / 10000).toFixed(1)}万`, cls: 'text-[#B45309]' },
                      ].map((item) => (
                        <div key={item.label} className="border-l-2 border-[#EDF2F7] pl-2.5">
                          <div className="text-[11px] text-slate-400">{item.label}</div>
                          <div className={`mt-0.5 text-[13px] font-bold tabular-nums ${item.cls}`}>
                            {item.val}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div
                    className={`grid grid-cols-1 gap-3 sm:grid-cols-3 ${
                      financeEnabled
                        ? 'border-t border-[#EDF2F7] pt-3 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0'
                        : 'lg:col-span-12'
                    }`}
                  >
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-slate-500">自产 / 过单</div>
                      <CategoryBar
                        height={6}
                        segments={[
                          { label: '自产', value: structStats.selfPct, displayValue: `${structStats.selfPct}%`, color: '#2356D8' },
                          { label: '过单', value: structStats.passPct, displayValue: `${structStats.passPct}%`, color: '#4338CA' },
                        ]}
                      />
                    </div>
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-slate-500">账期 / 现结</div>
                      <CategoryBar
                        height={6}
                        segments={[
                          { label: '账期', value: structStats.creditPct, displayValue: `${structStats.creditPct}%`, color: '#D97706' },
                          { label: '现结', value: structStats.normalPayPct, displayValue: `${structStats.normalPayPct}%`, color: '#0F8A5F' },
                        ]}
                      />
                    </div>
                    <div>
                      <div className="mb-1.5 text-[11px] font-medium text-slate-500">服务归属</div>
                      <CategoryBar
                        height={6}
                        segments={[
                          { label: '我司', value: structStats.ourSvcPct, displayValue: `${structStats.ourSvcPct}%`, color: '#0E7490' },
                          { label: '原厂/三方', value: structStats.otherSvcPct, displayValue: `${structStats.otherSvcPct}%`, color: '#64748B' },
                        ]}
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 7 节点贯通式交互进度卡（<1280px 单行横滑真遮罩渐隐，>=1280px 7 列铺满） */}
          <div className="oa-scroll-fade-r xl:oa-scroll-fade-none flex flex-nowrap gap-2 overflow-x-auto pb-0.5 pr-7 snap-x no-scrollbar xl:grid xl:grid-cols-7 xl:overflow-visible xl:pb-0 xl:pr-0">
              {CONTRACT_STAGE_NODES.map((node, i) => {
                const st = stageCounts[node.key] || { count: 0, amount: 0 };
                const active = stageNodeFilter === node.key;
                const isLast = i === CONTRACT_STAGE_NODES.length - 1;
                const sharePct =
                  st.count > 0
                    ? Math.max(20, Math.min(100, Math.round((st.count / Math.max(1, contracts.length)) * 100)))
                    : 0;
                return (
                  <button
                    key={node.key}
                    type="button"
                    onClick={() => setStageNodeFilter((cur) => (cur === node.key ? '全部' : node.key))}
                    className={`group relative w-[98px] shrink-0 snap-start overflow-hidden rounded-lg border px-2.5 py-2 text-left transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2356D8]/30 md:w-[106px] md:px-2.5 md:py-2.5 xl:w-auto xl:px-3 ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF] shadow-[0_2px_10px_rgba(35,86,216,0.12)]'
                        : 'border-[#E2E8F0] bg-[#FAFBFD] hover:border-[#9BB8FD] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px]">
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9.5px] font-bold tabular-nums ${
                            active
                              ? 'bg-[#2356D8] text-white'
                              : isLast && st.count > 0
                              ? 'bg-emerald-100 text-[#0F8A5F]'
                              : 'bg-[#E8EDF5] text-slate-500'
                          }`}
                        >
                          {i + 1}
                        </span>
                        <span className={`whitespace-nowrap ${active ? 'font-bold text-[#1D46B8]' : 'font-semibold text-slate-700'}`}>
                          {node.label}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[9.5px] tabular-nums text-slate-400">
                        {node.pct}%
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between tabular-nums md:mt-2">
                      <span
                        className={`text-[15.5px] font-bold leading-none md:text-[17px] ${
                          active
                            ? 'text-[#2356D8]'
                            : st.count === 0
                            ? 'text-slate-300'
                            : isLast
                            ? 'text-[#0F8A5F]'
                            : 'text-slate-900'
                        }`}
                      >
                        {st.count}
                        <span className="ml-0.5 text-[10.5px] font-normal text-slate-400">单</span>
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        ¥{(st.amount / 10000).toFixed(0)}万
                      </span>
                    </div>
                    <span
                      aria-hidden="true"
                      style={{ width: active ? '100%' : `${sharePct}%` }}
                      className={`absolute bottom-0 left-0 h-[2.5px] transition-all duration-200 ${
                        active
                          ? 'bg-[#2356D8]'
                          : st.count > 0
                          ? isLast
                            ? 'bg-[#0F8A5F]/65'
                            : 'bg-[#2356D8]/35 group-hover:bg-[#2356D8]/60'
                          : 'bg-transparent'
                      }`}
                    />
                  </button>
                );
              })}
          </div>
        </div>
      </div>
      </>
      )}

      {/* 黄金双行移动端工具条 + 平板/桌面均衡工具条 */}
      <FilterToolbar className="px-3 py-2 sm:px-4 sm:py-2.5 lg:px-6">
        {/* 手机端（<768px）：第一行搜索 + 高级筛选 + 主按钮；第二行通栏均衡 SegmentedTabs */}
        <div className="space-y-1.5 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索合同号 / 客户"
              widthClass="w-full"
              className="min-w-0 flex-1 [&_input]:h-9 [&_input]:text-[13px]"
            />
            <button
              type="button"
              onClick={() => setMobileFilterOpen((v) => !v)}
              aria-expanded={mobileFilterOpen}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[9px] border px-2.5 text-xs font-medium transition ${
                mobileFilterOpen || activeMobileFilterCount > 0
                  ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                  : 'border-[#D2DCE9] bg-white text-slate-600'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>筛选</span>
              {activeMobileFilterCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2356D8] px-1 text-[10px] font-bold text-white tabular-nums">
                  {activeMobileFilterCount}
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
                  切进项票
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => launchContractWorkflow('wf_sales_contract')}
                className="oa-btn-create h-9 shrink-0 whitespace-nowrap px-3 text-xs"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                新增
              </button>
            )}
          </div>

          <SegmentedTabs
            layoutId="sc-board-view-mobile"
            value={boardView}
            onChange={(v) => setBoardView(v as typeof boardView)}
            className="!flex w-full !flex-nowrap [&_button]:flex-1 [&_button]:justify-center [&_button]:px-1.5 [&_button]:text-[11.5px]"
            options={[
              { value: 'orders', label: '销售订单', count: tabCounts.all },
              { value: 'items', label: '产品清单', count: totalProductItemsCount },
              { value: 'abnormal', label: '异常合同', count: abnormalCount },
              { value: 'board', label: '商务看板' },
            ]}
          />

          <AnimatePresence initial={false}>
            {mobileFilterOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18 }}
                className="overflow-hidden"
              >
                <div className="space-y-2.5 border-t border-[#EDF2F7] pt-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-500">业务性质</span>
                    {activeMobileFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setBizFilter('全部');
                          setErpFilter('全部');
                          setStageNodeFilter('全部');
                        }}
                        className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#2356D8]"
                      >
                        <X className="h-3 w-3" />
                        重置筛选
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['全部', '自产', '过单'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setBizFilter(opt)}
                        className={`min-h-[34px] rounded-lg border text-xs font-medium transition ${
                          bizFilter === opt
                            ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                            : 'border-[#DCE4F0] bg-[#FAFBFD] text-slate-600'
                        }`}
                      >
                        {opt === '全部' ? '全部性质' : opt}
                      </button>
                    ))}
                  </div>

                  {erpEnabled && (
                    <>
                      <div className="text-[11px] font-medium text-slate-500">ERP 同步状态</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['全部', '已同步', '待同步'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setErpFilter(opt)}
                            className={`min-h-[34px] rounded-lg border text-xs font-medium transition ${
                              erpFilter === opt
                                ? 'border-[#2356D8] bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                                : 'border-[#DCE4F0] bg-[#FAFBFD] text-slate-600'
                            }`}
                          >
                            {opt === '全部' ? 'ERP 全部' : opt}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 平板（满宽均衡双行）与桌面端（>=1280px 单行） */}
        <div className="hidden flex-col gap-2 md:flex xl:flex-row xl:items-center xl:justify-between xl:gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              layoutId="sc-board-view-tabs"
              value={boardView}
              onChange={(v) => setBoardView(v as typeof boardView)}
              options={[
                { value: 'orders', label: '销售订单', count: tabCounts.all },
                { value: 'items', label: '产品清单', count: totalProductItemsCount },
                { value: 'abnormal', label: '异常合同', count: abnormalCount },
                { value: 'board', label: '商务看板' },
              ]}
            />
            {boardView !== 'board' && (
              <>
                {channelEnabled && (
                  <Select
                    aria-label="下游渠道"
                    size="small"
                    showSearch
                    optionFilterProp="label"
                    popupMatchSelectWidth={false}
                    value={channelFilter}
                    onChange={setChannelFilter}
                    className={`oa-antd-select-xs w-[144px] ${
                      channelFilter !== '全部' ? 'oa-antd-select-active' : ''
                    }`}
                    options={[{ value: '全部', label: '全部渠道' }, ...channelOptions]}
                  />
                )}
                {boardView === 'orders' && (
                  <Select
                    aria-label="账期与预警筛选"
                    size="small"
                    popupMatchSelectWidth={false}
                    value={topTab}
                    onChange={(v) => setTopTab(v as typeof topTab)}
                    className={`oa-antd-select-xs w-[124px] ${
                      topTab !== '总览' ? 'oa-antd-select-active' : ''
                    }`}
                    options={[
                      { value: '总览', label: '全部订单' },
                      { value: '账期合同', label: `账期 (${tabCounts.credit})` },
                      { value: '7天临期/超期预警', label: `临期预警 (${tabCounts.alert})` },
                    ]}
                  />
                )}
              </>
            )}
            {boardView === 'orders' && (
              <div className="inline-flex h-8 items-center rounded-lg border border-[#E2E8F0] bg-[#F3F6FA] p-0.5 text-xs">
                {(['全部', '自产', '过单'] as const).map((opt) => {
                  const active = bizFilter === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setBizFilter(opt)}
                      className={`relative rounded-md px-2.5 py-1 text-[11.5px] transition-colors ${
                        active ? 'font-semibold text-[#1D46B8]' : 'font-medium text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="sc-biz-filter"
                          transition={{ duration: 0.2, ease: EASE_OUT }}
                          className="absolute inset-0 rounded-md bg-white shadow-sm ring-1 ring-[#C7D8FE]"
                        />
                      )}
                      <span className="relative z-10">{opt === '全部' ? '全部性质' : opt}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 xl:w-auto xl:flex-nowrap xl:justify-end">
            {boardView !== 'board' && erpEnabled && (
              <Select
                aria-label="ERP 同步状态"
                size="small"
                popupMatchSelectWidth={false}
                value={erpFilter}
                onChange={(val) => setErpFilter(val as typeof erpFilter)}
                className={`oa-antd-select-xs w-[108px] ${
                  erpFilter !== '全部' ? 'oa-antd-select-active' : ''
                }`}
                styles={{ popup: { root: { minWidth: 124 } } }}
                options={[
                  { value: '全部', label: 'ERP 全部' },
                  { value: '已同步', label: 'ERP 已同步' },
                  { value: '待同步', label: 'ERP 待同步' },
                ]}
              />
            )}
            {boardView !== 'board' && (
              <SearchPillInput
                value={keyword}
                onChange={setKeyword}
                placeholder="合同号、采购单号、客户"
                widthClass="w-52"
              />
            )}
            {financeTab ? (
              onSwitchInvoice && (
                <button
                  type="button"
                  onClick={onSwitchInvoice}
                  className="oa-btn-ghost ml-auto h-8 whitespace-nowrap text-xs active:scale-[0.98] xl:ml-0"
                >
                  切换至进项开票
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={() => launchContractWorkflow('wf_sales_contract')}
                className="oa-btn-create ml-auto h-8 whitespace-nowrap text-xs active:scale-[0.98] xl:ml-0"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                新增销售合同
              </button>
            )}
          </div>
        </div>

        {/* 个人常用筛选视图条（与工具条单层细线衔接） */}
        <div className="mt-2 border-t border-[#EDF2F7] pt-1.5">
          <SavedViewBar
            pageCode={financeTab ? `sales_contracts_${financeTab}` : 'sales_contracts'}
            currentFilters={{
              topTab,
              stageNodeFilter,
              bizFilter,
              erpFilter,
              keyword,
            }}
            onApplyView={(f) => {
              if (f.topTab === '总览' || f.topTab === '账期合同' || f.topTab === '7天临期/超期预警') {
                setTopTab(f.topTab);
              }
              if (typeof f.stageNodeFilter === 'string') setStageNodeFilter(f.stageNodeFilter);
              if (f.bizFilter === '全部' || f.bizFilter === '自产' || f.bizFilter === '过单') {
                setBizFilter(f.bizFilter);
              }
              if (f.erpFilter === '全部' || f.erpFilter === '已同步' || f.erpFilter === '待同步') {
                setErpFilter(f.erpFilter);
              }
              if (typeof f.keyword === 'string') setKeyword(f.keyword);
            }}
          />
        </div>
      </FilterToolbar>

      {/* 商务看板视图 */}
      {boardView === 'board' && (
        <CommerceAnalyticsBoardPanel
          refreshSeq={d08Version}
          onSelectAbnormal={() => setBoardView('abnormal')}
        />
      )}

      {/* 产品清单视图 */}
      {boardView === 'items' && (
        <DataTableCard>
          <div className="overflow-x-auto">
            <table className="oa-table w-full min-w-[960px] text-xs">
              <thead>
                <tr>
                  <th className="py-2.5 pl-4 pr-2">
                    {channelEnabled ? '合同编号 / 下游渠道 → 终端客户' : '合同编号 / 客户名称'}
                  </th>
                  <th className="px-2 py-2.5">原厂品牌 / 产品线</th>
                  <th className="px-2 py-2.5">产品名称与型号</th>
                  <th className="px-2 py-2.5 text-right">数量</th>
                  <th className="px-2 py-2.5 text-right">含税单价</th>
                  <th className="px-2 py-2.5 text-right">行总额 / 折扣</th>
                  <th className="px-2 py-2.5">服务方式</th>
                  <th className="py-2.5 pl-2 pr-4 text-right">状态</th>
                </tr>
              </thead>
              <tbody>
                {productItemsList.length === 0 ? (
                  <TableEmptyState
                    colSpan={8}
                    title="暂无匹配的产品明细记录"
                    onReset={() => {
                      setChannelFilter('全部');
                      setKeyword('');
                    }}
                  />
                ) : (
                  productItemsList.map((item) => {
                    const parentRow = contracts.find((c) => c.id === item.contractId);
                    return (
                      <tr
                        key={item.id}
                        onClick={() => parentRow && openContractDrawer(parentRow, 'main')}
                        className="oa-row cursor-pointer"
                      >
                        <td className="py-2.5 pl-4 pr-2">
                          <div className="flex items-center gap-1.5">
                            <CodeChip value={item.contractCode} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                            {item.isAbnormal && (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626] ring-1 ring-rose-200">
                                异常
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-600">
                            {channelEnabled && item.channelName && (
                              <>
                                <span className="font-medium text-[#1D46B8]">{item.channelName}</span>
                                <ArrowRight className="h-3 w-3 shrink-0 text-slate-300" />
                              </>
                            )}
                            <span className="truncate">{item.customer}</span>
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <VendorLogo brand={item.brand} size="xs" variant="pill" />
                            <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-700">
                              {item.productLine}
                            </span>
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="font-semibold text-slate-900">{item.productName}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-400">{item.productModel}</div>
                        </td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-slate-800">
                          {item.quantity}
                        </td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-slate-700">
                          ¥{item.unitPrice.toLocaleString('zh-CN')}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <div className="font-semibold tabular-nums text-slate-900">
                            ¥{(item.totalAmount / 10000).toFixed(2)}万
                          </div>
                          <div className={`text-[10.5px] font-semibold tabular-nums ${item.overallDiscountPct < 70 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}`}>
                            折扣 {item.overallDiscountPct}%
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-slate-600">{item.serviceMode}</td>
                        <td className="py-2.5 pl-2 pr-4 text-right">
                          <StatusBadge value={item.stageNode} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={totalProductItemsCount}
            filteredTotal={productItemsList.length}
            summaryMetrics={[
              {
                label: '产品总额',
                value: `¥${(productItemsList.reduce((s, x) => s + x.totalAmount, 0) / 10000).toFixed(1)}万`,
                tone: 'brand',
              },
            ]}
          />
        </DataTableCard>
      )}

      {/* 手机端（<768px）：精工合同履约卡片流 */}
      <div className={`space-y-2.5 px-3 py-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] md:hidden ${boardView === 'orders' || boardView === 'abnormal' ? '' : 'hidden'}`}>
        {filtered.length === 0 ? (
          API_MODE === 'remote' && remoteContracts === null ? (
            <div className="space-y-2.5" aria-busy="true" aria-label="销售合同加载中">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="space-y-3 rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="oa-skeleton h-4 w-3/4 rounded" />
                    <span className="oa-skeleton h-5 w-14 rounded-full" />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="oa-skeleton h-5 w-24 rounded-md" />
                    <span className="oa-skeleton h-5 w-16 rounded-full" />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="oa-skeleton h-3.5 w-36 rounded" />
                    <span className="oa-skeleton h-4 w-20 rounded" />
                  </div>
                  <span className="oa-skeleton block h-12 w-full rounded-lg" />
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-[#DCE4F0] bg-white px-4 py-10 text-center text-xs text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="font-semibold text-slate-700">暂无符合条件的销售合同</div>
              <button
                type="button"
                onClick={() => {
                  setTopTab('总览');
                  setStageNodeFilter('全部');
                  setBizFilter('全部');
                  setErpFilter('全部');
                  setKeyword('');
                }}
                className="oa-btn-subtle mt-3 min-h-[38px] text-xs active:scale-[0.98]"
              >
                重置筛选条件
              </button>
            </div>
          )
        ) : (
          filtered.map((row) => {
            const amount = row.amount || 0;
            const recPct = amount
              ? Math.min(100, Math.round(((row.receivedAmount || 0) / amount) * 100))
              : 0;
            const invPct = amount
              ? Math.min(100, Math.round(((row.invoiceAmount || 0) / amount) * 100))
              : 0;
            const deliveryPct = Math.min(100, Math.max(0, Math.round(row.progress || 10)));
            const node = row.contractStageNode || (row.status === '已完成' ? '已完成' : '待采购');
            const stageIdx = Math.max(
              0,
              CONTRACT_STAGE_NODES.findIndex((n) => n.key === node)
            );
            const isDone = node === '已完成' || row.status === '已完成';
            const isAlert = isAlertContractRow(row);
            const isSigned = Boolean(sealMap[row.id]);
            const rowProfile = resolveContractProfile(row);
            const purchaseVal = row.purchaseAmount;

            return (
              <article
                key={row.id}
                onClick={() => openContractDrawer(row, financeTab || 'main')}
                className={`cursor-pointer rounded-xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:bg-[#FAFBFD] ${
                  isAlert
                    ? 'border-[#DCE4F0] border-l-[3px] border-l-[#DC2626]'
                    : 'border-[#DCE4F0]'
                }`}
              >
                {/* 顶行：合同标题 + 状态与预警徽标 */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900">
                      {row.title}
                    </h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {isAlert && (
                      <span className="whitespace-nowrap rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#BE123C] ring-1 ring-rose-200">
                        临期
                      </span>
                    )}
                    <span
                      className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${
                        isDone
                          ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                          : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                      }`}
                    >
                      {node}
                    </span>
                  </div>
                </div>

                {/* 编号 CodeChip + 品牌 Logo + 四态履约徽章 + 电子用印/非标归档 */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                  {row.brand && <VendorLogo brand={row.brand} size="xs" variant="pill" />}
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ${
                      FULFILLMENT_MODE_META[rowProfile.fulfillmentMode].badgeTone
                    }`}
                  >
                    {FULFILLMENT_MODE_META[rowProfile.fulfillmentMode].shortLabel}
                  </span>
                  {rowProfile.contractTemplateMode === 'party_a_custom' && rowProfile.countersignedPdfKey ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/70">
                      <ShieldCheck className="h-2.5 w-2.5" />
                      非标归档
                    </span>
                  ) : isSigned ? (
                    <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/70">
                      <ShieldCheck className="h-2.5 w-2.5" />
                      已用印
                    </span>
                  ) : null}
                  {purchaseEnabled && row.linkedPurchaseCode && (
                    <span className="whitespace-nowrap rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                      采 {row.linkedPurchaseCode.slice(-4)}
                    </span>
                  )}
                </div>

                {/* 渠道 + 客户名 + 折扣与异常标签 + 签约金额 */}
                <div className="mt-2.5 flex items-baseline justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {channelEnabled && row.channelName && (
                      <div className="truncate text-[11px] font-semibold text-[#1D46B8]">
                        {row.channelName}
                      </div>
                    )}
                    <div className="truncate text-[12px] font-medium text-slate-600">
                      {row.customer}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <span className="text-[15px] font-bold tracking-tight text-slate-900">
                      ¥{(amount / 10000).toFixed(1)}万
                    </span>
                    {row.overallDiscountPct != null && (
                      <span
                        className={`ml-1.5 rounded px-1 py-0.5 text-[10px] font-semibold ${
                          row.overallDiscountPct < 70
                            ? 'bg-rose-50 text-[#DC2626]'
                            : 'bg-[#EEF3FF] text-[#1D46B8]'
                        }`}
                      >
                        {row.overallDiscountPct}%折
                      </span>
                    )}
                  </div>
                </div>
                {row.isAbnormal && (
                  <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-[#BE123C]">
                    <AlertCircle className="h-3 w-3 shrink-0" />
                    <span className="truncate">{row.abnormalType || '异常合同'}{row.abnormalNote ? ` · ${row.abnormalNote}` : ''}</span>
                  </div>
                )}

                {/* 7 节点紧凑执行胶囊 */}
                <div className="mt-2 flex items-center gap-2">
                  <div
                    className="grid flex-1 grid-cols-7 gap-1"
                    aria-label={`合同执行进度 ${stageIdx + 1}/7 ${node}`}
                  >
                    {CONTRACT_STAGE_NODES.map((st, idx) => {
                      const doneStep = isDone || idx < stageIdx;
                      const curStep = !isDone && idx === stageIdx;
                      return (
                        <span
                          key={st.key}
                          title={st.label}
                          className={`h-[5px] rounded-full transition-colors ${
                            doneStep
                              ? 'bg-[#0F8A5F]'
                              : curStep
                              ? 'bg-[#2356D8]'
                              : 'bg-[#E2E8F0]'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <span className="shrink-0 whitespace-nowrap text-[10.5px] font-semibold tabular-nums text-slate-500">
                    {stageIdx + 1}/7 · {deliveryPct}%
                  </span>
                </div>

                {/* 收款 / 开票 / 交付 三项迷你进度条 */}
                <div className="mt-2.5 grid grid-cols-3 divide-x divide-[#E8EEF5] rounded-lg bg-[#F8FAFC] px-2 py-2">
                  {financeEnabled ? (
                    <>
                      <div className="min-w-0 pr-2">
                        <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                          <span>收款</span>
                          <span className="font-semibold tabular-nums text-slate-600">{recPct}%</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11.5px] font-bold tabular-nums text-slate-800">
                          ¥{((row.receivedAmount || 0) / 10000).toFixed(1)}万
                        </div>
                        <div className="mt-1 h-[3.5px] w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className={`h-full rounded-full ${
                              recPct >= 100
                                ? 'bg-[#0F8A5F]'
                                : recPct >= 50
                                ? 'bg-[#2356D8]'
                                : 'bg-[#D97706]'
                            }`}
                            style={{ width: `${recPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="min-w-0 px-2">
                        <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                          <span>开票</span>
                          <span className="font-semibold tabular-nums text-slate-600">{invPct}%</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11.5px] font-bold tabular-nums text-slate-800">
                          ¥{((row.invoiceAmount || 0) / 10000).toFixed(1)}万
                        </div>
                        <div className="mt-1 h-[3.5px] w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className={`h-full rounded-full ${
                              invPct >= 100 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                            }`}
                            style={{ width: `${invPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="min-w-0 pl-2">
                        <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                          <span>交付</span>
                          <span className="font-semibold tabular-nums text-slate-600">
                            {deliveryPct}%
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11.5px] font-semibold text-slate-800">
                          {node}
                        </div>
                        <div className="mt-1 h-[3.5px] w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className={`h-full rounded-full ${
                              isDone ? 'bg-[#0F8A5F]' : 'bg-[#0E7490]'
                            }`}
                            style={{ width: `${deliveryPct}%` }}
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="min-w-0 pr-2">
                        <div className="text-[10px] text-slate-400">业务性质</div>
                        <div className="mt-1 truncate text-[11.5px] font-semibold text-slate-800">
                          {row.businessType || '自产'}
                        </div>
                      </div>
                      <div className="min-w-0 px-2">
                        <div className="text-[10px] text-slate-400">签约日期</div>
                        <div className="mt-1 truncate text-[11.5px] font-semibold tabular-nums text-slate-800">
                          {formatContractDate(row.date, 'iso', '-')}
                        </div>
                      </div>
                      <div className="min-w-0 pl-2">
                        <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                          <span>交付</span>
                          <span className="font-semibold tabular-nums text-slate-600">
                            {deliveryPct}%
                          </span>
                        </div>
                        <div className="mt-1.5 h-[4px] w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                          <div
                            className={`h-full rounded-full ${
                              isDone ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                            }`}
                            style={{ width: `${deliveryPct}%` }}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* 底行：销售负责人 + 快捷操作键（触控热区 >= 36px） */}
                <div
                  className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <AvatarChip name={row.owner} showName size="sm" />
                    {erpEnabled &&
                      (row.erpSynced && row.financeSynced ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          ERP
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={API_MODE === 'remote'}
                          onClick={() => syncContractToErp(row.id, 'salesContracts')}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-[#B45309] ring-1 ring-amber-200"
                        >
                          <RefreshCw className="h-2.5 w-2.5" />
                          {API_MODE === 'remote' ? '待同步' : '同步'}
                        </button>
                      ))}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {!financeTab && (
                      <button
                        type="button"
                        onClick={() => setReviewContract(row)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-xs font-semibold text-[#B45309] transition hover:bg-amber-100"
                      >
                        <span>审核</span>
                      </button>
                    )}
                    {!financeTab && (
                      <button
                        type="button"
                        onClick={() => setPreviewContractId(row.id)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#D2DCE9] bg-white px-2.5 text-xs font-semibold text-slate-700 transition hover:border-[#93B4FD] hover:text-[#1D46B8] active:bg-[#F3F6FA]"
                      >
                        <FileCheck2 className="h-3.5 w-3.5 text-[#2356D8]" />
                        <span>{isSigned ? '签章' : '制式'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openContractDrawer(row, financeTab || 'main')}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#B6CEFE] bg-[#EEF3FF] px-3 text-xs font-semibold text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF] transition hover:bg-[#DCE7FE] active:scale-[0.99]"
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
            共 <strong className="font-semibold text-slate-900">{filtered.length}</strong> / {contracts.length} 份
          </span>
          <div className="flex items-center gap-3">
            <span>
              总额{' '}
              <strong className="font-semibold text-[#2356D8]">
                ¥{(metrics.totalSales / 10000).toFixed(1)}万
              </strong>
            </span>
            <span className="text-slate-300">|</span>
            <span>
              {financeEnabled ? '回款率 ' : '已完成 '}
              <strong className="font-semibold text-[#0F8A5F]">
                {financeEnabled ? `${metrics.collectionRate}%` : `${metrics.doneCount} 份`}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* 平板（768/1024 零裁切优先级分层）与桌面端（>=1280px 完整 7 列） */}
      <DataTableCard className={boardView === 'orders' || boardView === 'abnormal' ? 'hidden md:block' : 'hidden'}>
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-0 xl:min-w-[940px] text-xs">
            <thead>
              <tr>
                <SortableTh
                  label="销售合同与品牌"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-3.5 pr-2 xl:pl-4"
                />
                <th className="whitespace-nowrap px-2 py-2.5 xl:px-2.5">客户与负责人</th>
                <SortableTh
                  label={!isDesktop && financeEnabled ? '合同 / 回款' : purchaseEnabled ? '合同 / 采购额' : '合同金额'}
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className="px-2 xl:px-2.5"
                />
                <SortableTh
                  label="履约节点"
                  sortKey="progress"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-2 xl:px-2.5"
                />
                <th className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell xl:px-2.5">
                  {financeEnabled ? '回款进度' : '签约日期'}
                </th>
                <th className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell">
                  {erpEnabled ? 'ERP / 财务' : '业务性质'}
                </th>
                <th className="whitespace-nowrap py-2.5 pl-1.5 pr-3.5 text-right xl:pl-2 xl:pr-4">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                API_MODE === 'remote' && remoteContracts === null ? (
                  <TableSkeletonRows cols={7} rows={6} />
                ) : (
                  <TableEmptyState
                    colSpan={7}
                    title="暂无符合条件的销售合同"
                    onReset={() => {
                      setTopTab('总览');
                      setStageNodeFilter('全部');
                      setBizFilter('全部');
                      setErpFilter('全部');
                      setKeyword('');
                    }}
                  />
                )
              ) : (
                filtered.map((row) => {
                  const recPct = row.amount
                    ? Math.min(100, Math.round(((row.receivedAmount || 0) / row.amount) * 100))
                    : 0;
                  const node = row.contractStageNode || '待采购';
                  const isAlert = isAlertContractRow(row);
                  const isSigned = Boolean(sealMap[row.id]);
                  const rowProfile = resolveContractProfile(row);
                  const purchaseVal = row.purchaseAmount;

                  return (
                    <tr
                      key={row.id}
                      onClick={() => openContractDrawer(row, financeTab || 'main')}
                      className={`oa-row group cursor-pointer ${
                        isAlert
                          ? 'oa-row-danger !shadow-[inset_3px_0_0_#DC2626] hover:!shadow-[inset_3px_0_0_#DC2626]'
                          : ''
                      }`}
                    >
                      <td className="max-w-[162px] py-2.5 pl-3 pr-1.5 lg:max-w-[200px] xl:max-w-[276px] xl:pl-4 xl:pr-2">
                        <div
                          className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]"
                          title={row.title}
                        >
                          {row.title}
                        </div>
                        <div className="mt-1 flex flex-nowrap items-center gap-1 overflow-hidden">
                          <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          {row.brand && (
                            <>
                              <VendorLogo brand={row.brand} size="xs" className="shrink-0 xl:hidden" />
                              <VendorLogo brand={row.brand} size="xs" variant="pill" className="hidden shrink-0 xl:inline-flex" />
                            </>
                          )}
                          <span
                            className={`hidden shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 xl:inline-flex ${
                              FULFILLMENT_MODE_META[rowProfile.fulfillmentMode].badgeTone
                            }`}
                          >
                            {FULFILLMENT_MODE_META[rowProfile.fulfillmentMode].shortLabel}
                          </span>
                          {rowProfile.contractTemplateMode === 'party_a_custom' && rowProfile.countersignedPdfKey ? (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/70">
                              <ShieldCheck className="h-2.5 w-2.5" />
                              已归档
                            </span>
                          ) : isSigned ? (
                            <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/70">
                              <ShieldCheck className="h-2.5 w-2.5" />
                              已用印
                            </span>
                          ) : null}
                          {purchaseEnabled && row.linkedPurchaseCode && (
                            <span className="hidden shrink-0 whitespace-nowrap rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] text-slate-500 2xl:inline-flex">
                              采 {row.linkedPurchaseCode.slice(-4)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[140px] px-1.5 py-2.5 text-slate-700 lg:max-w-[168px] xl:max-w-[230px] xl:px-2.5">
                        {channelEnabled && (
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#1D46B8]">
                            <span className="truncate" title={row.channelName}>{row.channelName || '直客渠道'}</span>
                            <ArrowRight className="h-3 w-3 shrink-0 text-slate-300" />
                          </div>
                        )}
                        <div className={`${channelEnabled ? 'mt-0.5 ' : ''}truncate font-medium text-slate-800`} title={row.customer}>
                          {row.customer}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <AvatarChip name={row.owner} showName size="sm" />
                          {row.overallDiscountPct != null && (
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                row.overallDiscountPct < 70
                                  ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                  : 'bg-[#EEF3FF] text-[#1D46B8]'
                              }`}
                            >
                              {row.overallDiscountPct}%折
                            </span>
                          )}
                          {row.isAbnormal && (
                            <span className="shrink-0 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#BE123C] ring-1 ring-rose-200">
                              {row.abnormalType || '异常'}
                            </span>
                          )}
                          {isAlert && !row.isAbnormal && (
                            <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] ring-1 ring-amber-200">
                              临期
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-1.5 py-2.5 text-right xl:px-2.5">
                        <AmountCell
                          value={Number(((row.amount || 0) / 10000).toFixed(1))}
                          unit="万"
                          decimals={1}
                        />
                        {financeEnabled && (
                          <div className="mt-0.5 text-[10.5px] font-medium tabular-nums text-[#0F8A5F] lg:hidden">
                            已收 {recPct}%
                          </div>
                        )}
                        {purchaseEnabled && (
                          <div className="mt-0.5 hidden text-[10.5px] tabular-nums text-slate-400 lg:block">
                            {!row.linkedPurchaseCode && purchaseVal == null ? '未关联采购'
                              : canUnmaskAmount && purchaseVal == null ? '采购金额待确认'
                              : '采 ' + maskMoneyText(purchaseVal, canUnmaskAmount, 'wan')}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-1.5 py-2.5 xl:px-2.5">
                        {/* 768/1024 紧凑双行节点+进度，1440 保持原有同排节点+进度条 */}
                        <div className="flex flex-col gap-1 xl:flex-row xl:items-center xl:gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${
                                node === '已完成'
                                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                                  : 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                              }`}
                            >
                              {node}
                            </span>
                            <span className="text-[10.5px] font-semibold tabular-nums text-slate-500 xl:hidden">
                              {row.progress || 10}%
                            </span>
                          </div>
                          <div className="hidden xl:block">
                            <ProgressBar
                              value={row.progress || 10}
                              widthClass="w-10"
                              tone={node === '已完成' ? 'emerald' : 'brand'}
                            />
                          </div>
                        </div>
                        {erpEnabled && (
                          <div className="mt-1 xl:hidden">
                            <span
                              className={`inline-flex items-center gap-0.5 text-[10px] font-medium ${
                                row.erpSynced && row.financeSynced
                                  ? 'text-[#0F8A5F]'
                                  : 'text-[#B45309]'
                              }`}
                            >
                              {row.erpSynced && row.financeSynced ? 'ERP 已同步' : 'ERP 待同步'}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap px-1.5 py-2.5 lg:table-cell xl:px-2.5">
                        {financeEnabled ? (
                          <div className="w-[88px] xl:w-[106px]">
                            <div className="flex items-baseline justify-between gap-1 font-semibold tabular-nums text-slate-800">
                              <span>¥{((row.receivedAmount || 0) / 10000).toFixed(1)}万</span>
                              <span className="text-[10.5px] font-normal text-slate-400">
                                {recPct}%
                              </span>
                            </div>
                            <div className="mt-1">
                              <ProgressBar
                                value={recPct}
                                showLabel={false}
                                widthClass="w-[88px] xl:w-[106px]"
                                tone={recPct >= 100 ? 'emerald' : recPct >= 50 ? 'brand' : 'amber'}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="tabular-nums text-slate-600">
                            {formatContractDate(row.date, 'iso', '-')}
                          </span>
                        )}
                      </td>
                      <td
                        className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {erpEnabled ? (
                          row.erpSynced && row.financeSynced ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                              <CheckCircle2 className="h-3 w-3" />
                              已同步
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={API_MODE === 'remote'}
                              onClick={() => syncContractToErp(row.id, 'salesContracts')}
                              className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-amber-200 transition hover:bg-amber-100"
                            >
                              <RefreshCw className="h-3 w-3" />
                              {API_MODE === 'remote' ? '待同步' : '同步'}
                            </button>
                          )
                        ) : (
                          <StatusBadge value={row.businessType || '自产'} />
                        )}
                      </td>
                      <td
                        className="whitespace-nowrap py-2.5 pl-1.5 pr-3.5 text-right xl:pl-2 xl:pr-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {!financeTab && (
                            <button
                              type="button"
                              onClick={() => setReviewContract(row)}
                              className="rounded-full px-2 py-1 text-[11px] font-medium text-[#1D46B8] transition hover:bg-[#EEF3FF] active:scale-[0.98] xl:px-2.5"
                            >
                              审核
                            </button>
                          )}
                          {!financeTab && <button
                            type="button"
                            onClick={() => setPreviewContractId(row.id)}
                            className="rounded-full px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-[#EDF2F7] hover:text-[#2356D8] active:scale-[0.98] xl:px-2.5"
                          >
                            制式
                          </button>}
                          <ActionPill onClick={() => openContractDrawer(row, financeTab || 'main')}>
                            {action}
                          </ActionPill>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={contracts.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '合同总额', value: `¥${(metrics.totalSales / 10000).toFixed(1)}万`, tone: 'brand' },
            ...(financeEnabled
              ? [{ label: '回款率', value: `${metrics.collectionRate}%`, tone: 'emerald' as const }]
              : [{ label: '已完成', value: `${metrics.doneCount} 份`, tone: 'emerald' as const }]),
          ]}
        />
      </DataTableCard>

      {/* 销售合同 9 联全周期履约抽屉（按 FeatureKey 动态裁剪） */}
      <Drawer
        open={Boolean(activeContract)}
        onClose={() => setActiveId(null)}
        title={activeContract?.title || ''}
        subtitle={activeContract ? `${activeContract.code} · ${activeContract.customer}` : ''}
        badge={
          activeContract ? (
            <StatusBadge value={activeContract.contractStageNode || '待采购'} />
          ) : undefined
        }
        tone={activeContract?.contractStageNode === '已完成' ? 'emerald' : 'brand'}
        widthClass="max-w-4xl"
        allowFullscreen={!isCompact}
        bodyClassName="!px-3.5 !py-3 sm:!px-6 sm:!py-5"
        headerExtra={
          activeContract ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setReviewContract(activeContract)}
                className="oa-btn-ghost h-7 px-2 text-[11px] font-semibold text-[#1D46B8] sm:px-2.5 sm:text-[11.5px]"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                <span>审核 / 驳回</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewContractId(activeContract.id)}
                className="oa-btn-ghost h-7 px-1.5 text-[11px] sm:px-2.5 sm:text-[11.5px]"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-[#2356D8]" />
                <span className="sm:hidden">{activeSeal ? '用印' : '签章'}</span>
                <span className="hidden sm:inline">
                  {activeSeal ? '查看签章合同' : '制式合同/用印'}
                </span>
              </button>
              {erpEnabled && API_MODE !== 'remote' && (
                <button
                  type="button"
                  onClick={() => syncContractToErp(activeContract.id, 'salesContracts')}
                  aria-label={activeContract.erpSynced ? '重推 ERP' : '同步 ERP'}
                  title={activeContract.erpSynced ? '重推 ERP' : '同步 ERP'}
                  className="oa-btn-ghost h-7 w-7 justify-center px-0 text-[11.5px] sm:w-auto sm:px-2.5"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
                  <span className="hidden sm:inline">
                    {activeContract.erpSynced ? '重推 ERP' : '同步 ERP'}
                  </span>
                </button>
              )}
            </div>
          ) : null
        }
        footer={
          activeContract ? (() => {
            const nextStage = getNextStageNode(activeContract);
            const curNode = activeContract.contractStageNode || '待审批';
            const isCompleted = curNode === '已完成' || activeContract.status === '已完成';
            const urgeKey = `${activeContract.id}:${curNode}`;
            return (
              <div className="flex w-full flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
                <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
                  {purchaseEnabled && canUnmaskAmount && approved && !isCompleted && (
                    <button
                      type="button"
                      onClick={() => launchContractWorkflow('wf_purchase_contract', activeContract)}
                      className="oa-btn-ghost min-h-[34px] justify-center text-xs sm:min-h-0"
                    >
                      <ShoppingCart className="h-3.5 w-3.5" />
                      下发采购
                    </button>
                  )}
                  {nextStage && (
                    <button
                      type="button"
                      onClick={() =>
                        handleUrgeNode(activeContract, curNode, activeContract.owner)
                      }
                      className="oa-btn-ghost min-h-[34px] justify-center text-xs sm:min-h-0"
                    >
                      <BellRing className="h-3.5 w-3.5 text-[#2356D8]" />
                      {urgedMap[urgeKey] ? `已催办 ${urgedMap[urgeKey]}` : `催办「${curNode}」`}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {API_MODE === 'remote' ? <StatusBadge value={curNode} /> : nextStage ? (
                    <button
                      type="button"
                      onClick={() => advanceContractNode(activeContract)}
                      className="oa-btn-brand min-h-[38px] w-full justify-center text-xs sm:min-h-0 sm:w-auto"
                    >
                      <span>推进至「{nextStage.label}」</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F8A5F]">
                      <CheckCircle2 className="h-4 w-4" />
                      履约已完成
                    </span>
                  )}
                </div>
              </div>
            );
          })() : null
        }
      >
        {activeContract && (() => {
          const recPct = activeContract.amount
            ? Math.min(100, Math.round((activeReceived / activeContract.amount) * 100))
            : 0;
          const gaugeValue = financeEnabled ? recPct : activeContract.progress || 10;
          const gaugeLabel = financeEnabled ? '回款' : '履约';
          const execRecords = activeContract.contractExecRecords || [];
          const inboundList = mergeExecRecords(
            execRecords.filter((r) => r.kind === 'inbound'),
            remoteFulfillment?.inboundRecords
          );
          const outboundList = mergeExecRecords(
            [
              ...(API_MODE !== 'remote' ? activeProfile.directShipRecords || [] : []),
              ...(API_MODE !== 'remote' ? activeProfile.licenseRecords || [] : []),
              ...execRecords.filter((r) => r.kind === 'outbound'),
            ],
            remoteFulfillment?.outboundRecords
          );
          const invoiceList = mergeExecRecords(
            execRecords.filter((r) => r.kind === 'invoice'),
            remoteFulfillment?.invoiceRecords
          );
          const returnList = mergeExecRecords(
            execRecords.filter((r) => r.kind === 'return'),
            remoteFulfillment?.returnRecords.filter(r => !('purchaseOrderId' in r))
          );

          const addressList = mergeExecRecords(
            execRecords.filter((r) => r.kind === 'address'),
            remoteFulfillment?.addressRecords
          );
          const dedupedLegacyReturns = returnList.filter(
            (r) =>
              !contractReturns.some(
                (cr) =>
                  cr.returnNo === r.code ||
                  (cr.refundAmount === r.amount && r.remark?.includes(cr.productName))
              )
          );
          const totalReturnCount = contractReturns.length + dedupedLegacyReturns.length;

          const tabBadgeCount = (id: ContractSubTab): number | undefined => {
            if (id === 'inbound' && inboundList.length > 0) return inboundList.length;
            if (id === 'outbound' && outboundList.length > 0) return outboundList.length;
            if (id === 'invoice' && invoiceList.length > 0) return invoiceList.length;
            if (id === 'return' && totalReturnCount > 0) return totalReturnCount;
            if (id === 'address' && addressList.length > 0) return addressList.length;
            return undefined;
          };

          return (
            <div className="space-y-3 text-xs sm:space-y-4">
              {/* 顶部单层清爽履约总览卡（概览指标 + 7 节点进度轨 + 履约清单，零套盒） */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="flex flex-col gap-2.5 px-3.5 py-2.5 sm:flex-row sm:items-center sm:gap-4 sm:px-5 sm:py-4">
                  <div className="flex shrink-0 items-center gap-3 sm:gap-3.5 sm:pr-5">
                    <RingGauge
                      value={gaugeValue}
                      size={isMobile ? 48 : 64}
                      strokeWidth={isMobile ? 5 : 6}
                      color={gaugeValue >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel={gaugeLabel}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-400">合同含税总额</div>
                      <div className="mt-0.5 text-[15px] font-bold tabular-nums text-slate-900 sm:text-base">
                        ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${
                            FULFILLMENT_MODE_META[activeProfile.fulfillmentMode].badgeTone
                          }`}
                        >
                          {FULFILLMENT_MODE_META[activeProfile.fulfillmentMode].shortLabel}
                        </span>
                        {activeProfile.contractTemplateMode === 'party_a_custom' && (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-amber-200/80">
                            {activeProfile.countersignedPdfKey ? '非标已归档' : '甲方非标'}
                          </span>
                        )}
                        {activeSeal ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                            <ShieldCheck className="h-3 w-3" />
                            已电子用印
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPreviewContractId(activeContract.id)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#DCE7FE]"
                          >
                            待电子用印
                          </button>
                        )}
                        {erpEnabled && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                              activeContract.erpSynced
                                ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200/80'
                                : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200/80'
                            }`}
                          >
                            {activeContract.erpSynced ? 'ERP 已同步' : '待同步 ERP'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2 border-t border-[#EDF2F7] pt-2.5 sm:grid-cols-4 sm:gap-x-5 sm:gap-y-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                    {(financeEnabled
                      ? [
                          {
                            label: '已核销回款',
                            value: (
                              <span className="text-[13px] font-bold tabular-nums text-[#0F8A5F]">
                                ¥{activeReceived.toLocaleString('zh-CN')}
                              </span>
                            ),
                          },
                          {
                            label: '待收尾款',
                            value: (
                              <span
                                className={`text-[13px] font-bold tabular-nums ${
                                  activeRemaining > 0 ? 'text-[#DC2626]' : 'text-slate-400'
                                }`}
                              >
                                ¥{activeRemaining.toLocaleString('zh-CN')}
                              </span>
                            ),
                          },
                          {
                            label: '销售负责人',
                            value: <AvatarChip name={activeContract.owner} showName size="sm" />,
                          },
                          {
                            label: '主品牌',
                            value: activeContract.brand ? (
                              <VendorLogo brand={activeContract.brand} size="xs" variant="pill" />
                            ) : (
                              '综合集成'
                            ),
                          },
                        ]
                      : [
                          { label: '业务性质', value: activeContract.businessType || '自产' },
                          {
                            label: '签约日期',
                            value: (
                              <span className="tabular-nums">
                                {formatContractDate(activeContract.date, 'iso', '-')}
                              </span>
                            ),
                          },
                          {
                            label: '销售负责人',
                            value: <AvatarChip name={activeContract.owner} showName size="sm" />,
                          },
                          {
                            label: '主品牌',
                            value: activeContract.brand ? (
                              <VendorLogo brand={activeContract.brand} size="xs" variant="pill" />
                            ) : (
                              '综合集成'
                            ),
                          },
                        ]
                    ).map((it) => (
                      <div key={it.label} className="min-w-0">
                        <div className="text-[11px] font-medium text-slate-400">{it.label}</div>
                        <div className="mt-1 text-xs font-semibold text-slate-900">{it.value}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 7 节点履约进度轨（精确对齐首尾节点圆心无出头，手机端横滑配右缘渐隐） */}
                <div className="relative border-t border-[#EDF2F7] bg-[#F8FAFD]/85">
                  <div className="overflow-x-auto pr-5 no-scrollbar sm:overflow-visible sm:pr-0">
                    <DrawerStepRail
                      steps={CONTRACT_STAGE_NODES.map((n) => ({
                        key: n.key,
                        label: n.label,
                        subLabel: `${n.pct}%`,
                      }))}
                      currentIndex={Math.max(0, activeNodeIdx)}
                      completedAll={activeContract.contractStageNode === '已完成'}
                      className="!min-w-[460px] !rounded-none !border-0 !bg-transparent !px-2 !py-2.5 !shadow-none sm:!min-w-0 sm:!px-4 sm:!py-4 [&>div>div:first-child]:!left-[calc(100%/14)] [&>div>div:first-child]:!right-[calc(100%/14)]"
                    />
                  </div>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#F8FAFD] via-[#F8FAFD]/85 to-transparent sm:hidden"
                  />
                </div>

                {/* 已做 / 未做节点清单与一键催办（手机端默认单行紧凑折叠，释放 ~130px 业务视口；平板/桌面常显） */}
                {activeChecklist.length > 0 && (() => {
                  const doneCount = activeChecklist.filter((c) => c.done).length;
                  return (
                    <div className="border-t border-[#EDF2F7] bg-[#FAFBFD]">
                      <button
                        type="button"
                        onClick={() => setMobileChecklistOpen((v) => !v)}
                        aria-expanded={mobileChecklistOpen}
                        className="flex min-h-[36px] w-full items-center justify-between px-3.5 py-2 text-left text-[11.5px] sm:hidden"
                      >
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#0F8A5F]" />
                          <span>履约动作清单</span>
                          <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#1D46B8]">
                            {doneCount}/{activeChecklist.length}
                          </span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                          <span>{mobileChecklistOpen ? '收起' : '展开催办'}</span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform duration-200 ${
                              mobileChecklistOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </span>
                      </button>

                      <div
                        className={`${
                          mobileChecklistOpen ? 'block border-t border-[#EDF2F7]' : 'hidden'
                        } px-3.5 py-2.5 sm:block sm:border-t-0 sm:px-5 sm:py-3`}
                      >
                        <div
                          className="grid grid-cols-2 gap-x-5 gap-y-2 sm:grid-cols-3 sm:gap-x-6"
                          style={{
                            gridTemplateColumns:
                              activeChecklist.length >= 4
                                ? undefined
                                : `repeat(${Math.min(activeChecklist.length, isMobile ? 2 : activeChecklist.length)}, minmax(0, 1fr))`,
                          }}
                        >
                          {activeChecklist.map((act) => {
                            const urgeKey = `${activeContract.id}:${act.label}`;
                            const urgedTime = urgedMap[urgeKey];
                            return (
                              <div
                                key={act.key}
                                className="flex items-center justify-between gap-2 py-0.5 text-[11.5px]"
                              >
                                <span
                                  className={`inline-flex min-w-0 items-center gap-1.5 font-semibold ${
                                    act.done ? 'text-[#0F8A5F]' : 'text-slate-700'
                                  }`}
                                >
                                  {act.done ? (
                                    <Check className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                                  ) : (
                                    <Circle className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                                  )}
                                  <span className="truncate">{act.label}</span>
                                </span>
                                {act.done ? (
                                  <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F]">
                                    已做
                                  </span>
                                ) : urgedTime ? (
                                  <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                                    已催 {urgedTime}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleUrgeNode(activeContract, act.label, act.owner)}
                                    className="min-h-[28px] shrink-0 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#2356D8] transition hover:bg-[#DCE7FE] sm:min-h-0"
                                  >
                                    催办
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* 动态裁剪后的 9 页签履约工作台（手机端单行横滑聚焦+双侧渐隐遮罩，平板/桌面完整平铺） */}
              <DrawerSection noPadding>
                <div className="relative border-b border-[#EDF2F7] bg-[#F8FAFD]">
                  <div className="flex flex-nowrap items-center gap-1 overflow-x-auto px-3 py-2 pr-8 scroll-smooth no-scrollbar sm:flex-wrap sm:overflow-visible sm:px-4">
                    {detailTabs.map((t) => {
                      const cnt = tabBadgeCount(t.id);
                      const active = detailTab === t.id;
                      return (
                        <button
                          key={t.id}
                          ref={(el) => {
                            if (active) activeTabBtnRef.current = el;
                          }}
                          type="button"
                          onClick={() => setDetailTab(t.id)}
                          className={`relative inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors active:scale-[0.98] sm:min-h-0 sm:px-3 ${
                            active ? 'text-white' : 'text-slate-600 hover:bg-white hover:text-[#1D46B8]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="sc-drawer-tab"
                              transition={{ duration: 0.2, ease: EASE_OUT }}
                              className="absolute inset-0 rounded-lg bg-[#2356D8] shadow-sm"
                            />
                          )}
                          <span className="relative z-10">
                            {t.id === 'outbound' && mode !== 'warehouse'
                              ? FULFILLMENT_MODE_META[mode].shortLabel
                              : t.label}
                          </span>
                          {cnt !== undefined && (
                            <span
                              className={`relative z-10 rounded-full px-1.5 py-px text-[10px] tabular-nums ${
                                active ? 'bg-white/20 text-white' : 'bg-[#E6ECF5] text-slate-600'
                              }`}
                            >
                              {cnt}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-[#F8FAFD] to-transparent sm:hidden"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#F8FAFD] via-[#F8FAFD]/90 to-transparent sm:hidden"
                  />
                </div>

                <div className="p-3.5 sm:p-5">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={detailTab}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -6 }}
                      transition={{ duration: 0.2, ease: EASE_OUT }}
                    >
                      {detailTab === 'main' && (
                        <div className="space-y-4">
                          {/* 客户与品牌、综合折扣概览条 */}
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE4F0] bg-[#F8FAFD] px-3.5 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {channelEnabled && (
                                <>
                                  <span className="rounded bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#1D46B8]">
                                    {activeContract.channelName || '渠道代理商'}
                                  </span>
                                  <span className="text-[10.5px] text-slate-400">
                                    ({activeContract.channelCategory || '核心渠道'})
                                  </span>
                                  <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                                </>
                              )}
                              <span className="font-semibold text-slate-900">{activeContract.customer}</span>
                              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                              {activeContract.brand ? (
                                <VendorLogo brand={activeContract.brand} size="xs" variant="pill" />
                              ) : (
                                <span className="font-medium text-slate-700">综合集成</span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                                  (activeContract.overallDiscountPct || 100) < 70
                                    ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                    : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                                }`}
                              >
                                综合折扣 {activeContract.overallDiscountPct ?? 100}%
                              </span>
                              {activeContract.isAbnormal && (
                                <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#DC2626] ring-1 ring-rose-200">
                                  {activeContract.abnormalType || '异常合同'}
                                </span>
                              )}
                            </div>
                          </div>

                          {activeContract.isAbnormal && activeContract.abnormalNote && (
                            <div className="flex items-start gap-2 rounded-lg bg-rose-50/70 px-3 py-2 text-[11.5px] text-[#BE123C] ring-1 ring-rose-200/80">
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <div>
                                <span className="font-semibold">{activeContract.abnormalType || '异常标记'}：</span>
                                <span>{activeContract.abnormalNote}</span>
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3 sm:gap-x-6 sm:gap-y-4">
                            {[
                              {
                                label: '合同编号',
                                value: (
                                  <CodeChip
                                    value={activeContract.code}
                                    onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                                  />
                                ),
                              },
                              {
                                label: '关联价格审批',
                                value: (
                                  <span className="font-mono text-[#1D46B8]">
                                    {activeContract.priceApprovalNo || '—'}
                                  </span>
                                ),
                              },
                              ...(purchaseEnabled
                                ? [
                                    {
                                      label: '关联采购单号',
                                      value: activeContract.linkedPurchaseCode || '待下发',
                                    },
                                  ]
                                : []),
                              {
                                label: '商务经办人',
                                value: (
                                  <AvatarChip
                                    name={activeContract.commerceHandlerName || '孙晓梅'}
                                    showName
                                    size="sm"
                                  />
                                ),
                              },
                              {
                                label: '销售负责人',
                                value: (
                                  <AvatarChip name={activeContract.owner} showName size="sm" />
                                ),
                              },
                              {
                                label: '签约日期',
                                value: (
                                  <span className="tabular-nums">
                                    {formatContractDate(activeContract.date, 'iso', '-')}
                                  </span>
                                ),
                              },
                              {
                                label: '业务性质 / 履约形态',
                                value: (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <StatusBadge value={activeContract.businessType || '自产'} />
                                    <span
                                      className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${
                                        FULFILLMENT_MODE_META[activeProfile.fulfillmentMode].badgeTone
                                      }`}
                                    >
                                      {FULFILLMENT_MODE_META[activeProfile.fulfillmentMode].shortLabel}
                                    </span>
                                  </div>
                                ),
                              },
                              {
                                label: '含税合同额 / 首尾款',
                                value: (
                                  <span className="tabular-nums">
                                    ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                                    <span className="ml-1.5 text-[10.5px] font-normal text-slate-400">
                                      (首¥{((activeContract.downPaymentAmount || 0) / 10000).toFixed(1)}万 / 尾¥{((activeContract.tailPaymentAmount || 0) / 10000).toFixed(1)}万)
                                    </span>
                                  </span>
                                ),
                              },
                              {
                                label: '培训费 / 资金利息 / 实际利润',
                                value: canUnmaskAmount ? (
                                  <span className="tabular-nums">
                                    <span className="text-slate-600">
                                      培 ¥{(activeContract.trainingFee || 0).toLocaleString('zh-CN')}
                                    </span>
                                    <span className="mx-1 text-slate-300">/</span>
                                    <span className="text-[#D97706]">
                                      息 ¥{(activeContract.fundingInterest || 0).toLocaleString('zh-CN')}
                                    </span>
                                    <span className="mx-1 text-slate-300">/</span>
                                    <span className="font-bold text-[#0F8A5F]">
                                      利 ¥{(activeContract.actualProfit || 0).toLocaleString('zh-CN')}
                                    </span>
                                  </span>
                                ) : (
                                  '¥ ***,***'
                                ),
                              },
                              {
                                label: '服务起止期',
                                value: (
                                  <span className="tabular-nums text-slate-700">
                                    {activeContract.serviceStartDate || activeContract.serviceEndDate
                                      ? `${activeContract.serviceStartDate || '待定'} ~ ${activeContract.serviceEndDate || '待定'}`
                                      : '按交付验收日起算 1 年'}
                                  </span>
                                ),
                              },
                              {
                                label: '电子用印 / 归档',
                                value:
                                  activeProfile.contractTemplateMode === 'party_a_custom'
                                    ? activeProfile.countersignedPdfKey
                                      ? '甲方非标 · 双章已归档'
                                      : '甲方非标 · 待归档'
                                    : activeSeal
                                    ? `已用印 · ${activeSeal.verifyCode}`
                                    : '标准制式 · 待用印',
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

                          {/* 合同产品清单明细 */}
                          {(activeContract.productItems || []).length > 0 && (
                            <div className="border-t border-[#EDF2F7] pt-3">
                              <div className="mb-2 text-[11.5px] font-semibold text-slate-700">
                                合同产品明细（{(activeContract.productItems || []).length} 项）
                              </div>
                              <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                                <table className="oa-table w-full text-xs">
                                  <thead>
                                    <tr>
                                      <th className="py-2 pl-3 pr-2">产品线</th>
                                      <th className="px-2 py-2">产品名称与型号</th>
                                      <th className="px-2 py-2">服务方式</th>
                                      <th className="px-2 py-2 text-right">数量</th>
                                      <th className="py-2 pl-2 pr-3 text-right">行总额</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(activeContract.productItems || []).map((pi) => (
                                      <tr key={pi.id} className="oa-row">
                                        <td className="py-2 pl-3 pr-2 font-semibold text-[#1D46B8]">
                                          {pi.productLine}
                                        </td>
                                        <td className="px-2 py-2">
                                          <div className="font-medium text-slate-900">{pi.productName}</div>
                                          <div className="font-mono text-[10.5px] text-slate-400">
                                            {pi.productModel}
                                          </div>
                                        </td>
                                        <td className="px-2 py-2 text-slate-600">{pi.serviceMode}</td>
                                        <td className="px-2 py-2 text-right tabular-nums text-slate-800">
                                          {pi.quantity}
                                        </td>
                                        <td className="py-2 pl-2 pr-3 text-right font-semibold tabular-nums text-slate-900">
                                          ¥{pi.totalAmount.toLocaleString('zh-CN')}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {detailTab === 'price' && (
                        <div className="space-y-3.5">
                          <TrueMarginWaterfallCard
                            targetType="contract"
                            targetId={activeContract.id}
                            hints={{
                              salesAmount: activeContract.amount,
                              purchaseAmount: activeContract.purchaseAmount,
                              marginRate: activeContract.marginRate,
                              masked: !canUnmaskAmount,
                            }}
                            compact
                          />
                          {API_MODE === 'remote' ? (
                            <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                              <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 text-xs">
                                <span className="font-semibold text-slate-800">关联价格审批单</span>
                                <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                                  {remoteFulfillment?.priceApprovals?.length || 0} 单
                                </span>
                              </div>
                              {remoteFulfillment?.priceApprovals?.length ? (
                                <div className="divide-y divide-[#EDF2F7]">
                                  {remoteFulfillment.priceApprovals.map((item) => (
                                    <div key={item.code} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
                                      <div className="flex min-w-0 items-center gap-2.5">
                                        <CodeChip value={item.code} copyable={false} />
                                        <span className="font-semibold tabular-nums text-slate-800">
                                          {canUnmaskAmount ? <AmountCell value={item.amount} /> : '***'}
                                        </span>
                                      </div>
                                      <StatusBadge
                                        value={
                                          ({ approved: '已通过', rejected: '已驳回', cancelled: '已撤销' } as Record<string, string>)[item.status] ||
                                          '审批中'
                                        }
                                      />
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div className="py-6 text-center text-xs text-slate-400">暂无关联价格审批记录</div>
                              )}
                            </div>
                          ) : canUnmaskAmount ? (
                            <div className="min-w-0 overflow-x-auto">
                              <PriceApprovalDecisionPanel
                                docNo={`JGSP-${activeContract.code.slice(-6)}`}
                                contractId={activeContract.id}
                                customerName={activeContract.customer}
                                projectName={activeContract.title}
                                salesAmount={activeContract.amount || 1000000}
                                purchaseAmount={activeContract.purchaseAmount}
                                marginRate={activeContract.marginRate ?? 26.5}
                                compact
                                hideTrueMargin
                              />
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                                <Lock className="h-4 w-4" />
                              </span>
                              <div className="font-semibold text-slate-700">采购底价与毛利已隐藏</div>
                              <div className="text-[11.5px] text-slate-400 tabular-nums">
                                当前合同含税销售额 ¥{(activeContract.amount || 0).toLocaleString('zh-CN')} · 价格审批已通过
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {detailTab === 'payment' && (
                        <div className="space-y-3 sm:space-y-4">
                          <ContractMilestoneRail
                            contractId={activeContract.id}
                            contractTotalAmount={activeContract.amount || 0}
                            receivedAmount={activeReceived}
                            contractDate={formatContractDate(activeContract.date, 'iso', getTodayStr())}
                            paymentTermDays={(activeContract as NormalizedSalesContractRow).paymentTermDays}
                            deliveryEnabled={deliveryEnabled}
                            approved={approved}
                            reloadToken={milestoneReloadSeq}
                            onPrefillReceipt={(amt, stageName) => {
                              setPayAmount(String(amt));
                              setPayRemark(stageName);
                              window.requestAnimationFrame(() => payInputRef.current?.focus());
                            }}
                            onPrefillInvoice={(amt, stageName) => {
                              setInvoiceAmountInput(String(amt));
                              setInvoiceRemarkInput(stageName);
                              setDetailTab('invoice');
                            }}
                            onToast={pushToast}
                          />

                          {/* 单行清爽回款摘要（避免与顶部摘要卡重复堆叠，直接露出核销表单与流水） */}
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-[#EDF2F7] pb-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                              <Banknote className="h-4 w-4 text-[#0F8A5F]" />
                              登记收款核销
                            </span>
                            <div className="flex flex-wrap items-center gap-2 text-[11.5px] tabular-nums">
                              <span className="text-slate-500">
                                已收{' '}
                                <strong className="text-[#0F8A5F]">
                                  ¥{activeReceived.toLocaleString('zh-CN')}
                                </strong>
                              </span>
                              <span className="text-slate-300">|</span>
                              <span className="text-slate-500">
                                待收{' '}
                                <strong
                                  className={
                                    activeRemaining > 0 ? 'text-[#DC2626]' : 'text-slate-400'
                                  }
                                >
                                  ¥{activeRemaining.toLocaleString('zh-CN')}
                                </strong>
                              </span>
                            </div>
                          </div>

                          {/* 登记核销表单 */}
                          {activeRemaining > 0 ? (
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-medium text-slate-500">
                                  快捷填入金额
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPayAmount(
                                        String(
                                          Math.min(
                                            activeRemaining,
                                            Math.round((activeContract.amount || 0) * 0.3)
                                          )
                                        )
                                      )
                                    }
                                    className="min-h-[28px] rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8] hover:bg-[#DCE7FE] sm:min-h-0"
                                  >
                                    30% 节点款
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPayAmount(String(activeRemaining))}
                                    className="min-h-[28px] rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F] hover:bg-emerald-100 sm:min-h-0"
                                  >
                                    全额结清
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12 sm:gap-2">
                                <input
                                  ref={payInputRef}
                                  type="number"
                                  min={0}
                                  value={payAmount}
                                  onChange={(e) => setPayAmount(e.target.value)}
                                  placeholder={`最高可核销 ¥${activeRemaining.toLocaleString('zh-CN')}`}
                                  className={`oa-input h-9 py-1 text-[13px] tabular-nums sm:col-span-4 sm:h-8 sm:text-xs ${
                                    payValidation && !payValidation.ok
                                      ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                      : ''
                                  }`}
                                />
                                <input
                                  value={payBankNo}
                                  onChange={(e) => setPayBankNo(e.target.value)}
                                  placeholder="银行回单流水号"
                                  className="oa-input h-9 py-1 font-mono text-[13px] sm:col-span-3 sm:h-8 sm:text-xs"
                                />
                                <input
                                  value={payRemark}
                                  onChange={(e) => setPayRemark(e.target.value)}
                                  placeholder="核销备注"
                                  className="oa-input h-9 py-1 text-[13px] sm:col-span-3 sm:h-8 sm:text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    !approved || submittingPay ||
                                    !payAmount.trim() ||
                                    Boolean(payValidation && !payValidation.ok)
                                  }
                                  onClick={handleSubmitReceipt}
                                  className="oa-btn-brand h-9 justify-center active:scale-[0.98] sm:col-span-2 sm:h-8"
                                >
                                  {submittingPay && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                  <span>{submittingPay ? '提交中...' : '确认核销'}</span>
                                </button>
                              </div>

                              {/* 超额实时拦截警示条 */}
                              {payValidation && !payValidation.ok && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
                                  <span className="inline-flex items-center gap-1.5">
                                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                    {payValidation.message}
                                  </span>
                                  {payValidation.excess > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => setPayAmount(String(activeRemaining))}
                                      className="rounded bg-white px-2 py-1 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 hover:bg-rose-100/50"
                                    >
                                      调整为 ¥{activeRemaining.toLocaleString('zh-CN')}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3.5 py-2.5 font-medium text-[#0F8A5F]">
                              <CheckCircle2 className="h-4 w-4" />
                              本合同已完成 100% 收款核销。
                            </div>
                          )}

                          <VerificationHistory records={remoteFulfillment?.receiptVerifications} flows={contractCashFlows} />

                          {/* 关联银行回款流水（手机端卡片化） */}
                          {contractCashFlows.length > 0 && (
                            <div className="border-t border-[#EDF2F7] pt-3">
                              <div className="mb-2 text-[11.5px] font-semibold text-slate-600">
                                关联对公收款流水
                              </div>
                              <div className="space-y-2 sm:space-y-0 sm:divide-y sm:divide-[#EDF2F7]">
                                {contractCashFlows.map((flow) => (
                                  <div
                                    key={flow.id}
                                    className="rounded-lg bg-[#F8FAFC] p-3 sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-2 sm:rounded-none sm:bg-transparent sm:p-0 sm:py-2"
                                  >
                                    <div className="flex items-start justify-between gap-2 sm:block sm:min-w-0">
                                      <span className="break-all font-medium text-slate-800">
                                        {[flow.flowNo, flow.summary].filter(Boolean).join(' · ')}
                                      </span>
                                      <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-[#0F8A5F] sm:hidden">
                                        +¥{flow.credit.toLocaleString('zh-CN')}
                                      </span>
                                      <span className="hidden text-[11px] tabular-nums text-slate-400 sm:ml-2 sm:inline">
                                        {formatContractDate(flow.tradeDate, 'iso', '-')} · {flow.verifier}
                                      </span>
                                    </div>
                                    <div className="mt-1 text-[11px] tabular-nums text-slate-400 sm:hidden">
                                      {formatContractDate(flow.tradeDate, 'iso', '-')} · {flow.verifier}
                                    </div>
                                    <span className="hidden shrink-0 font-semibold tabular-nums text-[#0F8A5F] sm:inline">
                                      +¥{flow.credit.toLocaleString('zh-CN')}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {detailTab === 'purchase' && (
                        <div className="space-y-3">
                          {activeProfile.fulfillmentMode !== 'pure_service' &&
                            canUnmaskAmount &&
                            approved &&
                            !(activeContract.contractStageNode === '已完成' || activeContract.status === '已完成') && (
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2.5">
                                <span className="text-[11.5px] font-semibold text-slate-700">
                                  背靠背关联采购单（{orders.length}）
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setSplitModalOpen(true)}
                                    className="oa-btn-brand h-8 px-3 text-xs"
                                  >
                                    <Layers className="h-3.5 w-3.5" />
                                    1 销拆 N 采
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      launchContractWorkflow('wf_purchase_contract', activeContract)
                                    }
                                    className="oa-btn-ghost h-8 px-3 text-xs"
                                  >
                                    <ShoppingCart className="h-3.5 w-3.5" />
                                    单张采购
                                  </button>
                                </div>
                              </div>
                            )}

                          {orders.length ? (
                            <div className="divide-y divide-[#EDF2F7]">
                              {orders.map((linkedPurchase) => (
                                <div key={linkedPurchase.id} className="space-y-3 py-3 first:pt-0 last:pb-0">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                                        <span className="truncate">{linkedPurchase.title}</span>
                                        {linkedPurchase.brand && (
                                          <VendorLogo
                                            brand={linkedPurchase.brand}
                                            size="xs"
                                            variant="pill"
                                          />
                                        )}
                                      </div>
                                      <div className="mt-1 font-mono text-[11px] text-slate-400">
                                        {linkedPurchase.code} · {linkedPurchase.customer}
                                      </div>
                                    </div>
                                    <StatusBadge value={linkedPurchase.status} />
                                  </div>
                                  <div className="grid grid-cols-1 gap-4 rounded-lg bg-[#F8FAFD] px-4 py-3 sm:grid-cols-3">
                                    {[
                                      {
                                        label: '采购含税额',
                                        value:
                                          canUnmaskAmount && linkedPurchase.amount != null ? (
                                            <span className="tabular-nums">
                                              ¥{(linkedPurchase.amount || 0).toLocaleString('zh-CN')}
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center gap-1 font-mono text-slate-400">
                                              <Lock className="h-3 w-3" />
                                              ¥ ***,***
                                            </span>
                                          ),
                                      },
                                      {
                                        label: '采购负责人',
                                        value: (
                                          <AvatarChip
                                            name={linkedPurchase.owner}
                                            showName
                                            size="sm"
                                          />
                                        ),
                                      },
                                      {
                                        label: '交付进度',
                                        value: linkedPurchase.extra || linkedPurchase.status,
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
                              ))}
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center gap-2.5 py-7 text-center text-slate-500">
                              <div>
                                {activeProfile.fulfillmentMode === 'pure_service'
                                  ? '纯自研技服合同，无需上游外采'
                                  : '尚未关联上游采购订单'}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {detailTab === 'inbound' && (
                        <div className="space-y-3.5">
                          {orderPicker}
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-800">采购入库登记</span>
                            <StatusBadge
                              value={activeChecklist.find(item => item.key === 'inbound')?.done ? '已完成' : '进行中'}
                            />
                          </div>
                          <SnBarcodeScannerInput
                            contractId={activeContract.id}
                            value={inboundSns}
                            onChange={setInboundSns}
                            expectedQty={expectedOutboundQty}
                            disabled={!approved || submittingExec}
                            compact
                          />
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <div className="sm:col-span-4">
                              <Select
                                aria-label="入库仓库"
                                size="small"
                                className="oa-antd-select-xs w-full"
                                value={inboundWarehouse}
                                onChange={setInboundWarehouse}
                                options={WAREHOUSE_OPTIONS.map((wh) => ({ value: wh, label: wh }))}
                              />
                            </div>
                            <input
                              value={execRemarkInput}
                              onChange={(e) => setExecRemarkInput(e.target.value)}
                              placeholder="验货备注"
                              className="oa-input h-10 py-1 text-[13px] sm:col-span-6 sm:h-8 sm:text-xs"
                            />
                            <button
                              type="button"
                              disabled={!approved || submittingExec || inboundSns.length === 0 || (API_MODE === 'remote' && !selectedOrder)}
                              onClick={handleSubmitInbound}
                              className="oa-btn-brand h-10 justify-center active:scale-[0.98] sm:col-span-2 sm:h-8"
                            >
                              {submittingExec ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <PackageCheck className="h-3.5 w-3.5" />
                              )}
                              <span>登记入库</span>
                            </button>
                          </div>

                          <div className="space-y-2 border-t border-[#EDF2F7] pt-3 sm:space-y-0 sm:divide-y sm:divide-[#EDF2F7] sm:pt-0">
                            {inboundList.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无入库登记记录</div>
                            ) : (
                              inboundList.map((r) => (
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
                        <ContractFulfillmentModePanel
                          contract={activeContract}
                          mode={activeProfile.fulfillmentMode}
                          onModeChange={(_next: FulfillmentMode) => setProfileVersion((v) => v + 1)}
                          approved={approved}
                          expectedQty={expectedOutboundQty}
                          eligibleOrders={eligibleOrders}
                          selectedOrderId={stockOrderId}
                          onSelectOrderId={setStockOrderId}
                          records={outboundList}
                          operatorName={user?.name}
                          financeEnabled={financeEnabled}
                          onRecordAdded={(record, syncedAssets) => {
                            if (API_MODE !== 'remote') {
                              addContractExecRecord('salesContracts', activeContract.id, {
                                kind: 'outbound',
                                code: record.code,
                                date: record.date,
                                snCodes: record.snCodes,
                                remark: record.remark,
                              });
                              syncedAssets.forEach((asset, idx) => {
                                window.setTimeout(() => addCustomerAsset(asset), idx * 8);
                              });
                              setProfileVersion((v) => v + 1);
                            }
                          }}
                          onRefreshRemote={() => setReloadSeq((n) => n + 1)}
                          onGoPayment={() => setDetailTab('payment')}
                          onGoInvoice={() => setDetailTab('invoice')}
                          onToast={pushToast}
                        />
                      )}

                      {detailTab === 'invoice' && (
                        <div className="space-y-3.5">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-[#EDF2F7] pb-2.5">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                              <FileText className="h-4 w-4 text-[#2356D8]" />
                              销项开票登记
                            </span>
                            <div className="flex flex-wrap items-center gap-2 text-[11.5px] tabular-nums">
                              <span className="text-slate-500">
                                已开{' '}
                                <strong className="text-[#2356D8]">
                                  ¥{activeInvoiced.toLocaleString('zh-CN')}
                                </strong>
                              </span>
                              <span className="text-slate-300">|</span>
                              <span className="text-slate-500">
                                待开{' '}
                                <strong
                                  className={
                                    activeRemainInvoice > 0 ? 'text-[#B45309]' : 'text-[#0F8A5F]'
                                  }
                                >
                                  ¥{activeRemainInvoice.toLocaleString('zh-CN')}
                                </strong>
                              </span>
                            </div>
                          </div>

                          {activeRemainInvoice > 0 ? (
                            <div className="space-y-2.5">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                <input
                                  type="number"
                                  min={0}
                                  value={invoiceAmountInput}
                                  onChange={(e) => setInvoiceAmountInput(e.target.value)}
                                  placeholder={`最高可开 ¥${activeRemainInvoice.toLocaleString('zh-CN')}`}
                                  className={`oa-input h-10 py-1 text-[13px] tabular-nums sm:col-span-4 sm:h-8 sm:text-xs ${
                                    invoiceValidation && !invoiceValidation.ok
                                      ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                      : ''
                                  }`}
                                />
                                <div className="sm:col-span-3">
                                  <Select
                                    aria-label="发票类型"
                                    size="small"
                                    popupMatchSelectWidth={false}
                                    className="oa-antd-select-xs w-full"
                                    value={invoiceType}
                                    onChange={setInvoiceType}
                                    options={INVOICE_TYPE_OPTIONS.map((opt) => ({
                                      value: opt,
                                      label: opt,
                                    }))}
                                  />
                                </div>
                                <input
                                  value={invoiceNo}
                                  onChange={(e) => setInvoiceNo(e.target.value)}
                                  placeholder="发票号码"
                                  className="oa-input h-10 py-1 text-[13px] sm:col-span-3 sm:h-8 sm:text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    !approved || saving || !invoiceAmountInput.trim() ||
                                    Boolean(invoiceValidation && !invoiceValidation.ok)
                                  }
                                  onClick={handleSubmitInvoice}
                                  className="oa-btn-brand h-10 justify-center active:scale-[0.98] sm:col-span-2 sm:h-8"
                                >
                                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                  <span>登记开票</span>
                                </button>
                                <input
                                  value={invoiceRemarkInput}
                                  onChange={(e) => setInvoiceRemarkInput(e.target.value)}
                                  placeholder="开票备注"
                                  className="oa-input h-10 py-1 text-[13px] sm:col-span-12 sm:h-8 sm:text-xs"
                                />
                              </div>

                              {/* 开票超额实时校验拦截 */}
                              {invoiceValidation && !invoiceValidation.ok && (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
                                  <span className="inline-flex items-center gap-1.5">
                                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                    {invoiceValidation.message}
                                  </span>
                                  {invoiceValidation.excess > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setInvoiceAmountInput(String(activeRemainInvoice))
                                      }
                                      className="rounded bg-white px-2 py-1 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 hover:bg-rose-100/50"
                                    >
                                      调整为 ¥{activeRemainInvoice.toLocaleString('zh-CN')}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3.5 py-2.5 font-medium text-[#0F8A5F]">
                              <CheckCircle2 className="h-4 w-4" />
                              本合同已完成 100% 销项开票。
                            </div>
                          )}

                          <div className="space-y-2 border-t border-[#EDF2F7] pt-3 sm:space-y-0 sm:divide-y sm:divide-[#EDF2F7] sm:pt-0">
                            {invoiceList.length === 0 ? (
                              <div className="py-5 text-center text-slate-400">暂无开票明细记录</div>
                            ) : (
                              invoiceList.map((r) => (
                                <div
                                  key={r.id}
                                  className="rounded-lg bg-[#F8FAFC] p-3 sm:flex sm:items-center sm:justify-between sm:gap-2 sm:rounded-none sm:bg-transparent sm:p-0 sm:py-2.5"
                                >
                                  <div className="flex items-start justify-between gap-2 sm:block sm:min-w-0">
                                    <span className="break-all font-mono font-semibold text-[#1D46B8]">
                                      {r.code}
                                    </span>
                                    <span className="shrink-0 whitespace-nowrap font-bold tabular-nums text-[#0F8A5F] sm:hidden">
                                      ¥{(r.amount || 0).toLocaleString('zh-CN')}
                                    </span>
                                    <span className="hidden text-slate-600 sm:ml-2 sm:inline">{r.remark}</span>
                                  </div>
                                  <div className="mt-1 flex items-center justify-between gap-2 text-[11px] sm:mt-0 sm:shrink-0">
                                    <span className="break-words text-slate-600 sm:hidden">{r.remark}</span>
                                    <span className="hidden font-semibold tabular-nums text-[#0F8A5F] sm:inline">
                                      ¥{(r.amount || 0).toLocaleString('zh-CN')} · {formatContractDate(r.date, 'iso', '-')}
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

                      {detailTab === 'return' && (
                        <div className="space-y-3.5">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <input
                              value={returnProductInput}
                              onChange={(e) => setReturnProductInput(e.target.value)}
                              placeholder={
                                activeContract.productItems?.[0]?.productName || '退货产品名称'
                              }
                              className="oa-input h-9 py-1 text-xs sm:col-span-4 sm:h-8"
                            />
                            <input
                              type="number"
                              min={1}
                              value={returnQtyInput}
                              onChange={(e) => setReturnQtyInput(e.target.value)}
                              placeholder="数量"
                              className="oa-input h-9 py-1 text-xs tabular-nums sm:col-span-2 sm:h-8"
                            />
                            <input
                              type="number"
                              min={0}
                              value={returnAmountInput}
                              onChange={(e) => setReturnAmountInput(e.target.value)}
                              placeholder="退款金额（元）"
                              className={`oa-input h-9 py-1 text-xs tabular-nums sm:col-span-3 sm:h-8 ${
                                returnExceedsTotal
                                  ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                  : ''
                              }`}
                            />
                            <input
                              value={returnSnInput}
                              onChange={(e) => setReturnSnInput(e.target.value)}
                              placeholder="退回 SN 码（选填）"
                              className="oa-input h-9 py-1 font-mono text-xs sm:col-span-3 sm:h-8"
                            />
                            <input
                              value={returnRemarkInput}
                              onChange={(e) => setReturnRemarkInput(e.target.value)}
                              placeholder="退货原因与红字说明"
                              className="oa-input h-9 py-1 text-xs sm:col-span-9 sm:h-8"
                            />
                            <button
                              type="button"
                              disabled={!approved || saving || returnExceedsTotal || Number(returnAmountInput) <= 0}
                              onClick={async () => {
                                const amt = Number(returnAmountInput);
                                const qty = Math.max(1, Math.round(Number(returnQtyInput) || 1));
                                if (!amt || amt <= 0 || returnExceedsTotal) return;
                                const productName =
                                  returnProductInput.trim() ||
                                  activeContract.productItems?.[0]?.productName ||
                                  activeContract.title;
                                setSaving(true);
                                try {
                                  await createSalesContractReturn(activeContract.id, {
                                    contractCode: activeContract.code,
                                    productName,
                                    quantity: qty,
                                    refundAmount: amt,
                                    snCodes: parseSnCodes(returnSnInput),
                                    reason: returnRemarkInput.trim() || '销售退货红冲登记',
                                    operatorId: user?.id,
                                    operatorName: user?.name || '孙晓梅',
                                  });
                                  if (API_MODE !== 'remote') {
                                    addContractExecRecord('salesContracts', activeContract.id, {
                                      kind: 'return',
                                      code: `RT-${Date.now().toString().slice(-6)}`,
                                      date: getTodayStr(),
                                      amount: amt,
                                      remark: `${productName} ×${qty} · ${returnRemarkInput.trim() || '销售退货'}`,
                                    });
                                  }
                                  pushToast('已登记销售退货单', 'success');
                                  setD08Version((v) => v + 1);
                                  setReloadSeq((n) => n + 1);
                                  setReturnProductInput('');
                                  setReturnQtyInput('1');
                                  setReturnSnInput('');
                                  setReturnAmountInput('');
                                  setReturnRemarkInput('');
                                } catch {
                                  pushToast('退货登记失败，请核对可退金额与权限', 'error');
                                } finally {
                                  setSaving(false);
                                }
                              }}
                              className="oa-btn-ghost h-9 justify-center border-rose-200 text-[#BE123C] hover:bg-rose-50/50 active:scale-[0.98] sm:col-span-3 sm:h-8"
                            >
                              {saving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              <span>新建退货单</span>
                            </button>
                          </div>

                          {returnExceedsTotal && (
                            <div className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              退货金额不能超过合同总额 ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                            </div>
                          )}

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {contractReturns.length === 0 && returnList.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无销售退货记录</div>
                            ) : (
                              <>
                                {contractReturns.map((ret) => (
                                  <div
                                    key={ret.id}
                                    className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="font-mono font-semibold text-[#BE123C]">
                                          {ret.returnNo}
                                        </span>
                                        <span className="font-semibold text-slate-800">
                                          {ret.productName} × {ret.quantity}
                                        </span>
                                        <StatusBadge value={ret.status} />
                                      </div>
                                      <div className="mt-0.5 text-[11px] text-slate-500">
                                        {ret.reason}
                                        {ret.snCodes.length > 0 && ` · SN: ${ret.snCodes.join(', ')}`}
                                      </div>
                                    </div>
                                    <div className="shrink-0 text-right">
                                      <div className="font-semibold tabular-nums text-[#BE123C]">
                                        -¥{ret.refundAmount.toLocaleString('zh-CN')}
                                      </div>
                                      <div className="text-[10.5px] tabular-nums text-slate-400">
                                        {ret.operatorName} · {ret.createdAt}
                                      </div>
                                    </div>
                                  </div>
                                ))}
                                {dedupedLegacyReturns.map((r) => (
                                    <div
                                      key={r.id}
                                      className="flex items-center justify-between gap-2 py-2.5"
                                    >
                                      <div className="min-w-0">
                                        <span className="font-mono font-semibold text-[#BE123C]">
                                          {r.code}
                                        </span>
                                        <span className="ml-2 text-slate-600">{r.remark}</span>
                                      </div>
                                      <span className="shrink-0 font-semibold tabular-nums text-[#BE123C]">
                                        -¥{(r.amount || 0).toLocaleString('zh-CN')} · {formatContractDate(r.date, 'iso', '-')}
                                      </span>
                                    </div>
                                  ))}
                              </>
                            )}
                          </div>
                        </div>
                      )}

                      {detailTab === 'files' && (
                        <div className="space-y-4">
                          <NonStandardContractPanel key={activeContract.id}
                            contractId={activeContract.id}
                            contractCode={activeContract.code}
                            profile={activeProfile}
                            sealSnapshot={activeSeal}
                            canDownload={canDownload}
                            onProfileUpdated={() => API_MODE === 'remote' ? setReloadSeq(n => n + 1) : setProfileVersion(v => v + 1)}
                            onOpenStandardPreview={() => setPreviewContractId(activeContract.id)}
                            onToast={pushToast}
                          />
                        </div>
                      )}

                      {detailTab === 'address' && (() => {
                        const lockedAddr = !['待审批', '待采购'].includes(
                          activeContract.contractStageNode || '待采购'
                        );
                        return (
                          <div className="space-y-3.5">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                <MapPin className="h-3.5 w-3.5 text-[#2356D8]" />
                                当前收货地址
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                                  lockedAddr
                                    ? 'bg-rose-50 text-[#DC2626]'
                                    : 'bg-emerald-50 text-[#0F8A5F]'
                                }`}
                              >
                                {lockedAddr ? '已进入采购 · 锁定' : '可变更'}
                              </span>
                            </div>
                            <div className="rounded-lg bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-medium text-slate-700">
                              {activeContract.deliveryAddress ||
                                '深圳市南山区高新科技园核心数据中心机房'}
                            </div>
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <input
                                value={addressDraft}
                                onChange={(e) => setAddressDraft(e.target.value)}
                                disabled={lockedAddr}
                                placeholder={
                                  lockedAddr ? '进入采购后不可修改收货地址' : '输入新收货地址与签收联系人'
                                }
                                className="oa-input h-10 flex-1 py-1 text-[13px] disabled:cursor-not-allowed disabled:bg-slate-100 sm:h-8 sm:text-xs"
                              />
                              <button
                                type="button"
                                disabled={lockedAddr || !addressDraft.trim()}
                                onClick={() => {
                                  addContractExecRecord('salesContracts', activeContract.id, {
                                    kind: 'address',
                                    code: `ADDR-${Date.now().toString().slice(-5)}`,
                                    date: getTodayStr(),
                                    address: addressDraft.trim(),
                                    remark: `收货地址变更为：${addressDraft.trim()}`,
                                  });
                                  updateHubRow('salesContracts', activeContract.id, {
                                    deliveryAddress: addressDraft.trim(),
                                  });
                                  pushToast('收货地址变更已留痕保存', 'success');
                                  setAddressDraft('');
                                }}
                                className="oa-btn-brand h-10 justify-center px-3 sm:h-8"
                              >
                                保存地址变更
                              </button>
                            </div>
                            {addressList.length > 0 ? (
                              <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7] pt-2">
                                {addressList.map((r) => (
                                  <div key={r.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                                    <div className="min-w-0">
                                      <span className="font-mono font-semibold text-[#1D46B8]">{r.code}</span>
                                      <span className="ml-2 text-slate-600">{r.remark}</span>
                                    </div>
                                    <span className="shrink-0 tabular-nums text-slate-400">
                                      {formatContractDate(r.date, 'iso', '-')}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="border-t border-[#EDF2F7] pt-3 text-center text-xs text-slate-400">
                                暂无收货地址变更记录
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </motion.div>
                  </AnimatePresence>
                </div>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>

      <StandardContractPreviewModal
        open={Boolean(previewContract)}
        onClose={() => setPreviewContractId(null)}
        contract={previewContract}
        onSigned={(snapshot) => {
          setSignedOverrides((prev) => ({ ...prev, [snapshot.contractId]: snapshot }));
          setRemoteContracts((prev) =>
            prev
              ? prev.map((row) =>
                  row.id === snapshot.contractId
                    ? ({
                        ...row,
                        sealed: true,
                        sealedAt: snapshot.signedAt,
                        signerName: snapshot.signerName,
                      } as NormalizedSalesContractRow)
                    : row
                )
              : prev
          );
          if (API_MODE === 'remote') {
            setReloadSeq((n) => n + 1);
          }
        }}
      />
      {approval && <ContractApprovalModal {...approval} onClose={() => setApproval(null)}
        onSubmitted={() => { setApproval(null); setReloadSeq(n => n + 1); setD08Version(v => v + 1); }} />}
      {reviewContract && (
        <ContractApprovalModal
          purchase={false}
          mode="review"
          reviewContract={reviewContract}
          onClose={() => setReviewContract(null)}
          onSubmitted={() => {
            setReviewContract(null);
            setD08Version((v) => v + 1);
            setReloadSeq((n) => n + 1);
          }}
        />
      )}
      <SplitPurchaseOrdersModal
        open={splitModalOpen}
        contract={activeContract}
        remoteItems={remoteFulfillment?.items as Array<Record<string, unknown>> | undefined}
        operatorName={user?.name}
        onClose={() => setSplitModalOpen(false)}
        onSplitted={(res) => {
          setSplitModalOpen(false);
          setProfileVersion((v) => v + 1);
          pushToast(`已拆分生成 ${res.createdOrders.length} 张采购审批单`, 'success');
          if (API_MODE === 'remote') setReloadSeq((n) => n + 1);
        }}
      />
    </PageShell>
  );
};
