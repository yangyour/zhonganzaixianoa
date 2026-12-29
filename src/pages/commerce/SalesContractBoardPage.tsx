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
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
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
  Copy,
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
import { useMediaQuery, useViewport } from '@/hooks/useViewport';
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
  EmptyState,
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
  changeContractAddress,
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
import { copyText } from '@/utils/copyText';
import { getTodayStr } from '@/utils/date';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const WAREHOUSE_OPTIONS = ['深圳总部主仓', '华东分仓', '项目直发仓'] as const;
const INVOICE_TYPE_OPTIONS = ['数电专票 13%', '数电专票 6%', '电子普票'] as const;
const KPI_TILE_CLS =
  'min-w-0 !px-2.5 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5 [&_.oa-metric-val]:!text-[18px] sm:[&_.oa-metric-val]:!text-[22px] xl:[&_.oa-metric-val]:!text-[25px] [&_.text-slate-400]:text-slate-500';

// 小额用元显示，避免非零金额四舍五入为“0.0 万”。
function moneyParts(amount: number) {
  const abs = Math.abs(amount);
  if (abs >= 1e8) return { value: (amount / 1e8).toFixed(2), unit: '亿' };
  if (abs >= 1e4) return { value: (amount / 1e4).toFixed(1), unit: '万' };
  return { value: amount.toFixed(Number.isInteger(amount) ? 0 : 2), unit: '' };
}

function compactMoney(amount: number) {
  const { value, unit } = moneyParts(amount);
  return `¥${value}${unit}`;
}

function ContractWarning({ row }: { row: NormalizedSalesContractRow }) {
  const overdue = row.warning === '超期' || (row.daysToExpiry ?? 0) < 0;
  const label = overdue ? '超期' : row.daysToExpiry === 0 ? '今日到期' : '临期';
  return (
    <span
      title={row.expiryDate ? `到期日 ${row.expiryDate}` : row.warning}
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium ${
        overdue ? 'text-[#DC2626]' : 'text-[#B45309]'
      }`}
    >
      <AlertCircle className="h-3 w-3" />
      {label}
    </span>
  );
}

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
  const wideToolbar = useMediaQuery('(min-width: 1360px)');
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

  // 可用履约页签由套餐与合同履约形态共同决定。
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
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsFailed, setItemsFailed] = useState(false);
  const [returnsLoading, setReturnsLoading] = useState(false);
  const [returnProductInput, setReturnProductInput] = useState('');
  const [returnQtyInput, setReturnQtyInput] = useState('1');
  const [returnSnInput, setReturnSnInput] = useState('');

  const [topTab, setTopTab] = useState<'总览' | '账期合同' | '7天临期/超期预警'>('总览');
  const [stageNodeFilter, setStageNodeFilter] = useState<string>('全部');
  const [bizFilter, setBizFilter] = useState<'全部' | '自产' | '过单'>('全部');
  const [erpFilter, setErpFilter] = useState<'全部' | '已同步' | '待同步'>('全部');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [showFinanceSummary, setShowFinanceSummary] = useState(false);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const drawerContentRef = useRef<HTMLDivElement>(null);
  const boardId = useId();
  const reduceMotion = useReducedMotion();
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
  const [listLoading, setListLoading] = useState(API_MODE === 'remote');
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(false);
  const [urging, setUrging] = useState<Record<string, boolean>>({});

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

  const rawContracts = API_MODE === 'remote' ? remoteContracts : storeContracts;
  const contracts = useMemo(
    () => (rawContracts ?? []).map((r) => enrichSalesContractRow(r)),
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
    setItemsLoading(true);
    setItemsFailed(false);
    void listSalesContractItems(
      { channelId: channelFilter, keyword: debouncedKeyword },
      contracts,
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        // 旧接口可能返回合同摘要，不能当作带单价和行总额的产品明细展示。
        if (res.data.some((item) => item?.unitPrice == null || item.totalAmount == null)) {
          setItemsFailed(true);
          return;
        }
        setProductItemsList(res.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setItemsFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setItemsLoading(false);
      });
    return () => controller.abort();
  }, [boardView, channelFilter, debouncedKeyword, contracts, d08Version]);

  useEffect(() => {
    if (!activeId || detailTab !== 'return') return;
    const controller = new AbortController();
    setReturnsLoading(true);
    setContractReturns([]);
    void listSalesContractReturns(activeId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setContractReturns(res.data);
      })
      .catch(() => {
        if (!controller.signal.aborted) pushToast('退货明细加载失败', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setReturnsLoading(false);
      });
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
    setListLoading(true);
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
            tab: boardView === 'items' ? 'orders' : boardView,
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
      } finally {
        if (!controller.signal.aborted) setListLoading(false);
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

  // 只滚动页签栏，避免打开抽屉时把合同概览卷出视口。
  useEffect(() => {
    if (!activeId) return;
    const id = window.requestAnimationFrame(() => {
      const button = activeTabBtnRef.current;
      const rail = button?.parentElement;
      if (!button || !rail || rail.scrollWidth <= rail.clientWidth) return;
      const offset = button.getBoundingClientRect().left - rail.getBoundingClientRect().left;
      rail.scrollTo({
        left: rail.scrollLeft + offset - (rail.clientWidth - button.offsetWidth) / 2,
        behavior: reduceMotion ? 'auto' : 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(id);
  }, [detailTab, activeId, reduceMotion]);

  const filterCount =
    (topTab !== '总览' ? 1 : 0) +
    (channelEnabled && channelFilter !== '全部' ? 1 : 0) +
    (bizFilter !== '全部' ? 1 : 0) +
    (effectiveErpFilter !== '全部' ? 1 : 0) +
    (stageNodeFilter !== '全部' ? 1 : 0);
  const hasFilters = filterCount > 0 || Boolean(keyword.trim());
  const listPending = !activeId && (listLoading || (API_MODE === 'remote' && keyword.trim() !== debouncedKeyword.trim()));
  const purchaseAmountLabel = (amount?: number) =>
    maskMoneyText(amount, canUnmaskAmount, canUnmaskAmount && amount != null && Math.abs(amount) < 10000 ? 'yuan' : 'wan');

  const resetFilters = () => {
    setTopTab('总览');
    setChannelFilter('全部');
    setStageNodeFilter('全部');
    setBizFilter('全部');
    setErpFilter('全部');
    setKeyword('');
    searchRef.current?.querySelector('input')?.focus({ preventScroll: true });
  };

  const renderContractCode = (code: string) => (
    <button
      type="button"
      aria-label={`复制合同编号 ${code}`}
      title={`复制 ${code}`}
      className="group/code inline-flex min-w-0 max-w-full items-center gap-1 rounded-md text-slate-500 transition-colors hover:text-[#2356D8] focus-visible:outline-[#2356D8]"
      onClick={async (event) => {
        event.stopPropagation();
        try {
          await copyText(code);
          pushToast(`已复制 ${code}`, 'info');
        } catch {
          pushToast('复制失败，请手动复制合同编号', 'warning');
        }
      }}
    >
      <CodeChip value={code} copyable={false} className="group-hover/code:border-[#C7D8FE] group-hover/code:text-[#2356D8]" />
      <Copy className="h-3 w-3 shrink-0 md:opacity-0 md:group-hover/code:opacity-100 md:group-focus-visible/code:opacity-100" />
    </button>
  );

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

  const renderSyncState = (row: HubRow) => {
    if (row.erpSynced && row.financeSynced) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F8A5F]">
          <CheckCircle2 className="h-3.5 w-3.5" />
          <span>{isMobile ? 'ERP 已同步' : '已同步'}</span>
        </span>
      );
    }
    if (API_MODE === 'remote') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#B45309]">
          <RefreshCw className="h-3 w-3" />
          <span>{isMobile ? 'ERP 待同步' : '待同步'}</span>
        </span>
      );
    }
    return (
      <button
        type="button"
        title={`同步 ${row.code} 至 ERP`}
        onClick={(event) => {
          event.stopPropagation();
          syncContractToErp(row.id, 'salesContracts');
        }}
        className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[#2356D8] transition-colors hover:bg-[#EEF3FF]"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        同步
      </button>
    );
  };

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

  useEffect(() => {
    if (!activeContractId) return;
    const dialog = drawerContentRef.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog) return;
    const opener = document.activeElement;
    activeTabBtnRef.current?.focus({ preventScroll: true });
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.defaultPrevented) return;
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button, input, select, textarea, a[href], [tabindex]'
      )).filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (first && event.target === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    dialog.addEventListener('keydown', keepFocus);
    return () => {
      dialog.removeEventListener('keydown', keepFocus);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [activeContractId]);

  // 打开抽屉时按合同 ID 单次拉取聚合履约与银行流水（严禁将非稳定数组/函数放入依赖）
  useEffect(() => {
    if (!activeContractId) {
      setContractCashFlows([]);
      setRemoteFulfillment(null);
      setDetailLoading(false);
      setDetailError(false);
      return;
    }
    setDetailLoading(true);
    setDetailError(false);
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
          setDetailError(true);
        }
      } finally {
        if (!controller.signal.aborted) setDetailLoading(false);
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
    if (urging[key]) return;
    setUrging((prev) => ({ ...prev, [key]: true }));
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
    } finally {
      setUrging((prev) => ({ ...prev, [key]: false }));
    }
  };

  const openContractDrawer = (row: HubRow, initialTab: ContractSubTab = 'main') => {
    setRemoteFulfillment(null);
    setContractCashFlows([]);
    setChecklistOpen(false);
    setDetailLoading(true);
    setDetailError(false);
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
    setContractReturns([]);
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
  const onDetailTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const count = detailTabs.length;
    let next: number;
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % count; break;
      case 'ArrowLeft': next = (index + count - 1) % count; break;
      case 'Home': next = 0; break;
      case 'End': next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    setDetailTab(detailTabs[next].id);
    event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus({ preventScroll: true });
  };
  const eligibleOrders = orders.filter(order => order.status === (detailTab === 'inbound' || mode === 'direct_ship' ? '待入库' : '待出库'));
  const selectedOrder = eligibleOrders.length === 1 ? eligibleOrders[0] : eligibleOrders.find(o => o.id === stockOrderId);
  const orderPicker = API_MODE === 'remote' && eligibleOrders.length > 0 && (
    <Select
      aria-label="采购订单"
      disabled={!approved || submittingExec}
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
  const invalidReturn = returnExceedsTotal || (Boolean(returnAmountInput.trim()) && Number(returnAmountInput) <= 0);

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
        pushToast('入库已登记', 'success');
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
        pushToast('开票已登记', 'success');
        setReloadSeq((n) => n + 1);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '开票登记失败', 'warning');
    } finally {
      setSaving(false);
    }
  };

  const salesMoney = moneyParts(metrics.totalSales);
  const purchaseMoney = moneyParts(metrics.totalPurchase);
  const receivedMoney = moneyParts(metrics.totalReceived);
  const emptyTitle = boardView === 'abnormal'
    ? hasFilters ? '暂无符合条件的异常合同' : '暂无异常合同'
    : hasFilters ? '暂无符合条件的销售合同' : '暂无销售合同';
  const showingOrders = boardView === 'orders' || boardView === 'abnormal';
  const showChannel = channelEnabled && boardView !== 'board';
  const selectedChannel = channelOptions.find((option) => option.value === channelFilter)?.label;
  const channelSelector = showChannel && (
    <Select
      aria-label="下游渠道"
      size="small"
      showSearch
      optionFilterProp="label"
      popupMatchSelectWidth={false}
      value={channelFilter}
      onChange={setChannelFilter}
      className={`oa-antd-select-xs w-[144px] shrink-0 ${
        channelFilter !== '全部' ? 'oa-antd-select-active' : ''
      }`}
      options={[{ value: '全部', label: '全部渠道' }, ...channelOptions]}
    />
  );
  const hasTabCounts = API_MODE !== 'remote' || remoteTabCounts !== null;
  const initialLoad = listLoading && !remoteContracts?.length;
  const unavailableDetail = API_MODE === 'remote' && !remoteFulfillment && (detailLoading || detailError);
  const sortLabel = sortState?.key === 'amount' ? '合同金额' : sortState?.key === 'progress' ? '履约进度' : '合同名称';
  const disclosureTransition = { duration: reduceMotion ? 0 : 0.2, ease: EASE_OUT };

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
    <PageShell className="min-w-0 [&_button:focus-visible]:outline-[#2356D8]">
      <span className="sr-only" role="status">
        {showingOrders && (listPending ? '销售合同加载中' : `共 ${filtered.length} 份销售合同`)}
        {showingOrders && !listPending && sortState && `，按${sortLabel}${sortState.dir === 'asc' ? '升序' : '降序'}排列`}
        {boardView === 'items' && (itemsLoading || listPending ? '产品清单加载中' : itemsFailed ? '产品清单加载失败' : `共 ${productItemsList.length} 项产品`)}
      </span>
      <FilterToolbar>
        <div className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between">
          <div role="group" aria-label="销售合同视图" className="min-w-0">
            <SegmentedTabs
              layoutId={`${boardId}-view`}
              value={boardView}
              onChange={(v) => setBoardView(v as typeof boardView)}
              className="!flex !flex-nowrap [&_button]:flex-1 [&_button]:px-1.5 sm:[&_button]:px-2.5 [&_button]:focus-visible:ring-inset"
              options={[
                { value: 'orders', label: '销售订单', count: isMobile || !hasTabCounts ? undefined : tabCounts.all },
                { value: 'items', label: '产品清单', count: isMobile || initialLoad ? undefined : totalProductItemsCount },
                { value: 'abnormal', label: '异常合同', count: isMobile || initialLoad ? undefined : abnormalCount },
                { value: 'board', label: '商务看板' },
              ]}
            />
          </div>
          <div className="flex min-w-0 items-center justify-end gap-2 md:flex-1 md:basis-[344px]">
            {wideToolbar && channelSelector}
            {boardView !== 'board' && (
              <div
                ref={searchRef}
                role="search"
                aria-label={boardView === 'items' ? '搜索合同产品' : '搜索销售合同'}
                className="min-w-0 flex-1 md:max-w-[248px]"
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing || !keyword) return;
                  event.stopPropagation();
                  setKeyword('');
                  event.currentTarget.querySelector('input')?.focus();
                }}
              >
                <SearchPillInput
                  value={keyword}
                  onChange={(value) => {
                    setKeyword(value);
                    if (!value) searchRef.current?.querySelector('input')?.focus();
                  }}
                  placeholder={boardView === 'items' ? '合同号、产品或型号' : isMobile ? '合同号、客户' : '合同号、采购单号、客户'}
                  widthClass="w-full"
                  className="[&_button]:!right-1 [&_button]:!h-7 [&_button]:!w-7 [&_input]:pr-8"
                />
              </div>
            )}
            <button
              ref={filterButtonRef}
              type="button"
              aria-expanded={filtersOpen}
              aria-controls={`${boardId}-filters`}
              onClick={() => setFiltersOpen((v) => !v)}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors md:h-8 ${
                filtersOpen || (boardView !== 'board' && filterCount > 0)
                  ? 'border-[#C7D8FE] bg-[#EEF3FF] text-[#2356D8]'
                  : 'border-[#CBD5E1] bg-white text-slate-600 hover:border-[#2356D8] hover:text-[#2356D8]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {boardView === 'board' ? '常用视图' : <span>筛选<span className="hidden xl:inline">与视图</span></span>}
              {boardView !== 'board' && filterCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#2356D8] px-1 text-[10px] font-bold tabular-nums text-white">
                  {filterCount}
                </span>
              )}
            </button>
            {financeTab ? (
              onSwitchInvoice && (
                <button
                  type="button"
                  onClick={onSwitchInvoice}
                  aria-label="切换至进项开票"
                  className="oa-btn-ghost h-9 shrink-0 whitespace-nowrap px-2.5 text-xs md:h-8"
                >
                  {isMobile ? '进项开票' : '切换至进项开票'}
                </button>
              )
            ) : (
              <button
                type="button"
                aria-label="新增销售合同"
                onClick={() => launchContractWorkflow('wf_sales_contract')}
                className="oa-btn-create h-9 shrink-0 whitespace-nowrap px-3 text-xs md:h-8"
              >
                <span className="oa-btn-orb">
                  <DuoPlusStarIcon className="h-3 w-3" />
                </span>
                {isMobile ? '新增' : '新增销售合同'}
              </button>
            )}
          </div>
        </div>
        {!filtersOpen && boardView !== 'board' && (
          (showChannel && !wideToolbar && channelFilter !== '全部') || topTab !== '总览' ||
          bizFilter !== '全部' || effectiveErpFilter !== '全部'
        ) && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {showChannel && !wideToolbar && channelFilter !== '全部' && (
              <button
                type="button"
                aria-label="清除下游渠道"
                onClick={() => setChannelFilter('全部')}
                className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-md bg-[#EEF3FF] px-2 text-[#2356D8] hover:bg-[#C7D8FE]"
              >
                <span className="truncate">{selectedChannel || '下游渠道'}</span>
                <X className="h-3 w-3 shrink-0" />
              </button>
            )}
            {topTab !== '总览' && (
              <button
                type="button"
                aria-label="清除账期与预警筛选"
                onClick={() => setTopTab('总览')}
                className="inline-flex min-h-7 items-center gap-1 rounded-md bg-[#EEF3FF] px-2 text-[#2356D8] hover:bg-[#C7D8FE]"
              >
                {topTab === '账期合同' ? topTab : '临期与超期'}<X className="h-3 w-3" />
              </button>
            )}
            {bizFilter !== '全部' && (
              <button
                type="button"
                onClick={() => setBizFilter('全部')}
                aria-label={`清除业务性质 ${bizFilter}`}
                className="inline-flex min-h-7 items-center gap-1 rounded-md bg-[#EEF3FF] px-2 text-[#2356D8] hover:bg-[#C7D8FE]"
              >
                {bizFilter}<X className="h-3 w-3" />
              </button>
            )}
            {effectiveErpFilter !== '全部' && (
              <button
                type="button"
                onClick={() => setErpFilter('全部')}
                aria-label={`清除 ERP ${effectiveErpFilter}`}
                className="inline-flex min-h-7 items-center gap-1 rounded-md bg-[#EEF3FF] px-2 text-[#2356D8] hover:bg-[#C7D8FE]"
              >
                ERP {effectiveErpFilter}<X className="h-3 w-3" />
              </button>
            )}
            <button type="button" onClick={resetFilters} className="min-h-7 px-1 text-slate-600 hover:text-[#2356D8]">
              重置筛选
            </button>
          </div>
        )}
        <div
          id={`${boardId}-filters`}
          aria-hidden={!filtersOpen}
          className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none ${
            filtersOpen ? 'visible grid-rows-[1fr] opacity-100' : 'invisible grid-rows-[0fr] opacity-0'
          }`}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing || event.target instanceof HTMLInputElement) return;
            event.stopPropagation();
            setFiltersOpen(false);
            filterButtonRef.current?.focus();
          }}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="mt-2.5 space-y-2 border-t border-[#EDF2F7] pt-2.5">
              {boardView !== 'board' && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
                  {!wideToolbar && channelSelector}
                  {boardView === 'orders' && (
                    <>
                      <Select
                        aria-label="账期与预警筛选"
                        size="small"
                        popupMatchSelectWidth={false}
                        value={topTab}
                        onChange={(v) => setTopTab(v as typeof topTab)}
                        className={`oa-antd-select-xs w-[144px] ${
                          topTab !== '总览' ? 'oa-antd-select-active' : ''
                        }`}
                        options={[
                          { value: '总览', label: '全部订单' },
                          { value: '账期合同', label: hasTabCounts ? `账期 (${tabCounts.credit})` : '账期合同' },
                          { value: '7天临期/超期预警', label: hasTabCounts ? `临期与超期 (${tabCounts.alert})` : '临期与超期' },
                        ]}
                      />
                      <div role="group" aria-label="业务性质" className="flex items-center gap-2">
                        <span className="font-medium text-slate-500">业务性质</span>
                        {(['全部', '自产', '过单'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            aria-pressed={opt === bizFilter}
                            onClick={() => setBizFilter(opt)}
                            className="min-h-8 rounded-lg px-3 text-slate-600 transition-colors hover:bg-[#F3F6FA] aria-pressed:bg-[#EEF3FF] aria-pressed:font-semibold aria-pressed:text-[#2356D8]"
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {erpEnabled && (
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
                  <button
                    type="button"
                    onClick={resetFilters}
                    disabled={!hasFilters}
                    className="ml-auto inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 text-[#2356D8] enabled:hover:bg-[#EEF3FF] disabled:text-slate-400"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    重置筛选
                  </button>
                </div>
              )}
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
          </div>
        </div>
      </FilterToolbar>

      {/* 顶部 4 栏经营指标带与 7 节点进度条（商务看板模式下收起，避免与看板 5 指标带重复堆叠） */}
      {boardView !== 'board' && (
      <>
      <MetricBand cols={4} className={listPending ? 'opacity-70' : ''}>
        <MetricTile
          label="合同总额"
          value={initialLoad ? '—' : `¥${salesMoney.value}`}
          unit={initialLoad ? undefined : salesMoney.unit}
          subLabel={initialLoad ? '加载中' : `共 ${filtered.length} 份合同`}
          icon={<FileSignature className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
          className={KPI_TILE_CLS}
        />
        {purchaseEnabled ? (
          <MetricTile
            label="关联采购成本"
            value={initialLoad ? '—' : !canUnmaskAmount ? '¥ **.*' : metrics.costCount ? `¥${purchaseMoney.value}` : '—'}
            unit={!initialLoad && canUnmaskAmount && metrics.costCount ? purchaseMoney.unit : undefined}
            subLabel={initialLoad ? '加载中' : !canUnmaskAmount ? '底价已隐藏'
              : metrics.costCount ? `已计入 ${metrics.costCount} 份合同` : '暂无已审批采购'}
            icon={canUnmaskAmount ? <ShoppingCart className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            tone="amber"
            className={KPI_TILE_CLS}
          />
        ) : (
          <MetricTile
            label="履约完成率"
            value={filtered.length ? `${Math.round((metrics.doneCount / filtered.length) * 100)}%` : '—'}
            subLabel={initialLoad ? '加载中' : `已完成 ${metrics.doneCount} 份`}
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
            progress={filtered.length ? Math.round((metrics.doneCount / filtered.length) * 100) : 0}
            className={KPI_TILE_CLS}
          />
        )}
        {financeEnabled ? (
          <MetricTile
            label="已核销回款"
            value={initialLoad ? '—' : `¥${receivedMoney.value}`}
            unit={initialLoad ? undefined : receivedMoney.unit}
            subLabel={initialLoad ? '加载中' : `待收 ${compactMoney(metrics.unreceived)}`}
            icon={<Wallet className="h-3.5 w-3.5" />}
            tone="emerald"
            progress={filtered.length ? metrics.collectionRate : undefined}
            className={KPI_TILE_CLS}
          />
        ) : (
          <MetricTile
            label="电子用印"
            value={initialLoad ? '—' : metrics.sealedCount}
            unit={initialLoad ? undefined : '份'}
            subLabel={initialLoad ? '加载中' : `未用印 ${filtered.length - metrics.sealedCount} 份`}
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            tone="brand"
            className={KPI_TILE_CLS}
          />
        )}
        {erpEnabled ? (
          <MetricTile
            label="ERP / 财务同步"
            value={initialLoad ? '—' : metrics.syncedCount}
            unit={initialLoad ? undefined : '份'}
            subLabel={initialLoad ? '加载中' : `待同步 ${filtered.length - metrics.syncedCount} 份`}
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            tone="brand"
            className={KPI_TILE_CLS}
          />
        ) : (
          <MetricTile
            label="临期与超期"
            value={initialLoad ? '—' : tabCounts.alert}
            unit={initialLoad ? undefined : '份'}
            subLabel={initialLoad ? '加载中' : topTab === '7天临期/超期预警' ? '返回总览' : '查看预警合同'}
            icon={<AlertCircle className="h-3.5 w-3.5" />}
            tone={tabCounts.alert > 0 ? 'rose' : 'emerald'}
            highlight={tabCounts.alert > 0}
            active={topTab === '7天临期/超期预警'}
            onClick={() => setTopTab(topTab === '7天临期/超期预警' ? '总览' : '7天临期/超期预警')}
            className={KPI_TILE_CLS}
          />
        )}
      </MetricBand>

      <div className="px-3 pb-2.5 sm:px-4 sm:pb-3 lg:px-6">
        <section className="rounded-xl border border-[#E2E8F0] bg-white px-2 py-2 sm:px-3">
          <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
            <div className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-800">
              <TrendingUp className="h-4 w-4 shrink-0 text-[#2356D8]" />
              履约节点
              {stageNodeFilter !== '全部' && (
                <button
                  type="button"
                  onClick={() => setStageNodeFilter('全部')}
                  aria-label={`清除履约节点筛选 ${stageNodeFilter}`}
                  className="inline-flex min-h-7 items-center gap-1 rounded-md bg-[#EEF3FF] px-2 text-[11px] font-medium text-[#2356D8] transition-colors hover:bg-[#C7D8FE]"
                >
                  {stageNodeFilter}
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <button
              type="button"
              aria-expanded={showFinanceSummary}
              aria-controls={`${boardId}-summary`}
              onClick={() => setShowFinanceSummary((v) => !v)}
              className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#EEF3FF] hover:text-[#2356D8]"
            >
              {financeEnabled ? '资金与结构' : '合同结构'}
              <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 motion-reduce:transition-none ${showFinanceSummary ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <div role="group" aria-label="按履约节点筛选" className="grid grid-cols-4 gap-y-1 md:grid-cols-7">
            {CONTRACT_STAGE_NODES.map((node) => {
              const { count, amount } = stageCounts[node.key] || { count: 0, amount: 0 };
              const active = stageNodeFilter === node.key;
              const complete = node.key === '已完成';
              return (
                <button
                  key={node.key}
                  type="button"
                  aria-pressed={active}
                  title={`${node.label} · ${node.pct}% · ¥${amount.toLocaleString('zh-CN')}`}
                  onClick={() => setStageNodeFilter(active ? '全部' : node.key)}
                  className={`relative flex min-w-0 flex-col items-center gap-1 rounded-lg px-0.5 py-2 text-center tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 motion-reduce:transition-none md:gap-1.5 md:px-1 ${
                    active ? 'bg-[#EEF3FF] text-[#2356D8]' : 'text-slate-600 hover:bg-[#F3F6FA] hover:text-[#2356D8]'
                  }`}
                >
                  <span className="text-[11px] font-medium sm:text-xs">{node.label}</span>
                  <span className={`text-base font-semibold leading-none sm:text-lg sm:leading-none ${
                    active ? 'text-[#2356D8]' : !count ? 'text-slate-500' : complete ? 'text-[#0F8A5F]' : 'text-slate-900'
                  }`}>
                    {initialLoad ? '—' : count}
                    <span className="sr-only">份</span>
                  </span>
                  <span className="max-w-full truncate text-[10.5px] font-normal text-slate-500 sm:text-[11.5px]">
                    {initialLoad ? '—' : compactMoney(amount)}
                  </span>
                  {active && (
                    <motion.span
                      layoutId={`${boardId}-stage`}
                      transition={disclosureTransition}
                      className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[#2356D8]"
                    />
                  )}
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={stageNodeFilter === '全部'}
              onClick={() => setStageNodeFilter('全部')}
              className="flex flex-col items-center justify-center gap-1.5 rounded-lg text-[11px] font-medium text-slate-500 transition-colors hover:bg-[#F3F6FA] aria-pressed:bg-[#EEF3FF] aria-pressed:text-[#2356D8] md:hidden"
            >
              <Layers className="h-4 w-4" />
              全部节点
            </button>
          </div>
          <AnimatePresence initial={false}>
            {showFinanceSummary && (
              <motion.div
                id={`${boardId}-summary`}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={disclosureTransition}
                className="overflow-hidden"
              >
                {filtered.length === 0 ? (
                  <div className="mt-2 border-t border-[#EDF2F7] py-4 text-center text-xs text-slate-500">
                    {listPending ? '加载中' : emptyTitle}
                  </div>
                ) : (
                  <div className="mt-2 grid grid-cols-1 gap-4 border-t border-[#EDF2F7] px-2 py-3 text-xs 2xl:grid-cols-12">
                    {financeEnabled && (
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 2xl:col-span-7">
                        {[
                          { label: '合同总额', val: compactMoney(metrics.totalSales), cls: 'text-slate-900' },
                          { label: '累计已收', val: compactMoney(metrics.totalReceived), cls: 'text-[#0F8A5F]' },
                          { label: '待收金额', val: compactMoney(metrics.unreceived), cls: 'text-[#DC2626]' },
                          { label: '累计开票', val: compactMoney(structStats.invoicedTotal), cls: 'text-[#2356D8]' },
                          { label: '待开票额', val: compactMoney(structStats.unInvoicedTotal), cls: 'text-[#B45309]' },
                        ].map((item) => (
                          <div key={item.label} className="min-w-0">
                            <div className="text-[11px] text-slate-500">{item.label}</div>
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
                          ? 'border-t border-[#EDF2F7] pt-3 2xl:col-span-5 2xl:border-l 2xl:border-t-0 2xl:pl-4 2xl:pt-0'
                          : '2xl:col-span-12'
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
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>
      </>
      )}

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
          <div className="overflow-x-auto focus-visible:outline-[#2356D8]" tabIndex={0} role="region" aria-label="产品清单明细">
            <table aria-label="合同产品清单" aria-busy={listPending || itemsLoading} className={`oa-table w-full text-xs ${
              productItemsList.length && !itemsFailed ? 'min-w-[960px]' : ''
            }`}>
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
                {itemsLoading || listPending ? (
                  <TableSkeletonRows cols={8} rows={5} />
                ) : itemsFailed ? (
                  <TableEmptyState
                    colSpan={8}
                    title="产品清单加载失败"
                    resetLabel="重试"
                    onReset={() => setD08Version((v) => v + 1)}
                  />
                ) : productItemsList.length === 0 ? (
                  <TableEmptyState
                    colSpan={8}
                    title={hasFilters ? '暂无匹配的产品明细记录' : '暂无产品明细'}
                    onReset={hasFilters ? resetFilters : undefined}
                    resetLabel="重置筛选"
                  />
                ) : (
                  productItemsList.map((item) => {
                    const parentRow = contracts.find((c) => c.id === item.contractId);
                    return (
                      <tr
                        key={item.id}
                        onClick={(event) => {
                          if (!parentRow) return;
                          event.currentTarget.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')?.focus({ preventScroll: true });
                          openContractDrawer(parentRow, 'main');
                        }}
                        className={parentRow ? 'oa-row cursor-pointer focus-within:bg-[#F7F9FC]' : ''}
                      >
                        <td className="py-2.5 pl-4 pr-2">
                          <div className="flex items-center gap-1.5">
                            {renderContractCode(item.contractCode)}
                            {item.isAbnormal && (
                              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626] ring-1 ring-rose-200">
                                异常
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex max-w-[260px] flex-wrap items-center gap-1 text-[11px] text-slate-600">
                            {channelEnabled && item.channelName && (
                              <>
                                <span className="break-all font-medium text-[#1D46B8]">{item.channelName}</span>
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
                          {parentRow ? (
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              title={`查看合同 ${item.contractCode}`}
                              className="rounded text-left font-semibold text-slate-900 transition-colors hover:text-[#2356D8] focus-visible:text-[#2356D8]"
                            >
                              {item.productName}
                            </button>
                          ) : (
                            <span className="font-semibold text-slate-900">{item.productName}</span>
                          )}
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
                            {Math.abs(item.totalAmount) < 10000 ? compactMoney(item.totalAmount) : `¥${(item.totalAmount / 10000).toFixed(2)}万`}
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
          {!itemsLoading && !listPending && !itemsFailed && productItemsList.length > 0 && (
            <TableFooter
              total={totalProductItemsCount}
              filteredTotal={productItemsList.length}
              summaryMetrics={[
                {
                  label: '产品总额',
                  value: compactMoney(productItemsList.reduce((s, x) => s + x.totalAmount, 0)),
                  tone: 'brand',
                },
              ]}
            />
          )}
        </DataTableCard>
      )}

      {/* 手机端（<768px）：精工合同履约卡片流 */}
      <div aria-busy={listPending} className={`space-y-2.5 px-3 py-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] md:hidden ${showingOrders ? '' : 'hidden'}`}>
        {listPending ? (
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
        ) : !filtered.length ? (
          <div className="rounded-xl border border-[#E2E8F0] bg-white">
            <EmptyState
              icon={<FileText className="h-5 w-5" />}
              title={emptyTitle}
              action={hasFilters && (
                <button type="button" onClick={resetFilters} className="oa-btn-subtle min-h-9 text-xs">
                  <RotateCcw className="h-3.5 w-3.5" />
                  重置筛选
                </button>
              )}
            />
          </div>
        ) : (
          showingOrders && isMobile && filtered.map((row) => {
            const amount = row.amount || 0;
            const recPct = amount
              ? Math.min(100, Math.round(((row.receivedAmount || 0) / amount) * 100))
              : 0;
            const invPct = amount
              ? Math.min(100, Math.round(((row.invoiceAmount || 0) / amount) * 100))
              : 0;
            const deliveryPct = Math.min(100, Math.max(0, Math.round(row.progress ?? 10)));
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
                onClick={(event) => {
                  event.currentTarget.querySelector<HTMLButtonElement>('h3 button')?.focus({ preventScroll: true });
                  openContractDrawer(row, financeTab || 'main');
                }}
                className="cursor-pointer rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-sm transition-colors active:bg-[#F7F9FC]"
              >
                {/* 顶行：合同标题 + 状态与预警徽标 */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-semibold leading-snug text-slate-900">
                      <button type="button" className="line-clamp-2 break-all rounded text-left" title={row.title} aria-haspopup="dialog">
                        {row.title}
                      </button>
                    </h3>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusBadge value={node} />
                    {isAlert && <ContractWarning row={row} />}
                  </div>
                </div>

                {/* 编号 CodeChip + 品牌 Logo + 四态履约徽章 + 电子用印/非标归档 */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {renderContractCode(row.code)}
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
                <div className="mt-2.5 flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {channelEnabled && row.channelName && (
                      <div className="break-words text-[11px] font-semibold text-[#1D46B8]">
                        {row.channelName}
                      </div>
                    )}
                    <div className="break-words text-[12px] font-medium text-slate-600">
                      {row.customer}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <span className="text-[15px] font-semibold tracking-tight text-slate-900">
                      {compactMoney(amount)}
                    </span>
                    {row.overallDiscountPct != null && (
                      <span
                        className={`mt-1 block text-center rounded px-1 py-0.5 text-[10px] font-semibold ${
                          row.overallDiscountPct < 70
                            ? 'bg-rose-50 text-[#DC2626]'
                            : 'bg-[#EEF3FF] text-[#1D46B8]'
                        }`}
                      >
                        折扣 {row.overallDiscountPct}%
                      </span>
                    )}
                  </div>
                </div>
                {row.isAbnormal && (
                  <div className="mt-1.5 flex items-center gap-1 text-[11px] font-medium text-[#BE123C]">
                    <AlertCircle className="h-3 w-3 shrink-0" />
                    <span className="line-clamp-2 break-all">{row.abnormalType || '异常合同'}{row.abnormalNote ? ` · ${row.abnormalNote}` : ''}</span>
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

                {financeEnabled ? (
                  <div className="mt-3 grid grid-cols-2 gap-4">
                    {[
                      { label: '收款', value: row.receivedAmount, pct: recPct },
                      { label: '开票', value: row.invoiceAmount, pct: invPct },
                    ].map(({ label, value, pct }) => (
                      <div key={label} className="min-w-0 space-y-1.5 [&>div:last-child]:!flex">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                          <span>{label} {pct}%</span>
                          <span className="font-semibold tabular-nums text-slate-800">{compactMoney(value || 0)}</span>
                        </div>
                        <ProgressBar value={pct} showLabel={false} widthClass="w-full" tone={pct >= 100 ? 'emerald' : 'brand'} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <StatusBadge value={row.businessType || '自产'} />
                    <span className="tabular-nums">签约 {formatContractDate(row.date, 'iso', '-')}</span>
                  </div>
                )}

                {/* 底行：销售负责人 + 快捷操作键（触控热区 >= 36px） */}
                <div
                  className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <AvatarChip name={row.owner} showName size="sm" />
                    {erpEnabled && renderSyncState(row)}
                  </div>
                  <div className="ml-auto flex shrink-0 items-center gap-1.5">
                    {!financeTab && (
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        title={`审核 ${row.code}`}
                        onClick={() => setReviewContract(row)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-xs font-semibold text-[#B45309] transition hover:bg-amber-100"
                      >
                        <span>审核</span>
                      </button>
                    )}
                    {!financeTab && (
                      <button
                        type="button"
                        title={isSigned ? '查看签章合同' : '查看制式合同与用印'}
                        aria-haspopup="dialog"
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

        {!listPending && filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5 text-xs text-slate-500 tabular-nums">
            <span>
              共 <strong className="font-semibold text-slate-900">{filtered.length}</strong> 份
            </span>
            <div className="flex items-center gap-3">
              <span>
                总额{' '}
                <strong className="font-semibold text-[#2356D8]">
                  {compactMoney(metrics.totalSales)}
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
        )}
      </div>

      <DataTableCard className={showingOrders ? 'hidden md:block' : 'hidden'}>
        <div className="overflow-x-auto">
          <table aria-label="销售合同" aria-busy={listPending} className="oa-table w-full min-w-0 text-xs">
            <thead>
              <tr>
                <SortableTh
                  label="销售合同与品牌"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-3.5 pr-2 xl:pl-4"
                />
                <th className="whitespace-nowrap px-2 py-2.5 xl:px-2.5">{channelEnabled ? '渠道 / 客户与负责人' : '客户与负责人'}</th>
                <SortableTh
                  label={!isDesktop ? financeEnabled ? '合同 / 回款' : '合同金额' : purchaseEnabled ? '合同 / 采购额' : '合同金额'}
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
                <th className="sticky right-0 bg-[#F6F8FB] whitespace-nowrap lg:static lg:bg-transparent py-2.5 pl-1.5 pr-3.5 text-right xl:pl-2 xl:pr-4">操作</th>
              </tr>
            </thead>
            <tbody>
              {listPending ? (
                <TableSkeletonRows cols={isDesktop ? 7 : 5} rows={6} />
              ) : filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={7}
                  title={emptyTitle}
                  resetLabel="重置筛选"
                  onReset={hasFilters ? resetFilters : undefined}
                />
              ) : (
                showingOrders && !isMobile && filtered.map((row) => {
                  const recPct = row.amount
                    ? Math.min(100, Math.round(((row.receivedAmount || 0) / row.amount) * 100))
                    : 0;
                  const node = row.contractStageNode || (row.status === '已完成' ? '已完成' : '待采购');
                  const isAlert = isAlertContractRow(row);
                  const isSigned = Boolean(sealMap[row.id]);
                  const rowProfile = resolveContractProfile(row);
                  const purchaseVal = row.purchaseAmount;
                  const money = moneyParts(row.amount || 0);

                  return (
                    <tr
                      key={row.id}
                      onClick={(event) => {
                        event.currentTarget.querySelector<HTMLButtonElement>('td button')?.focus({ preventScroll: true });
                        openContractDrawer(row, financeTab || 'main');
                      }}
                      className="oa-row group cursor-pointer focus-within:bg-[#F7F9FC]"
                    >
                      <td className="max-w-[166px] py-3 pl-3.5 pr-2 lg:max-w-[208px] xl:max-w-[290px] xl:pl-4 2xl:max-w-[360px]">
                        <div className="flex min-w-0 items-center gap-2">
                          {row.brand && (
                            <span title={row.brand} className="inline-flex shrink-0">
                              <VendorLogo brand={row.brand} size="xs" showName className="[&>span]:hidden 2xl:[&>span]:inline" />
                            </span>
                          )}
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            className="min-w-0 truncate rounded text-left text-[13px] font-semibold text-slate-900 transition-colors group-hover:text-[#2356D8] focus-visible:text-[#2356D8]"
                            title={row.title}
                          >
                            {row.title}
                          </button>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {renderContractCode(row.code)}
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
                              折扣 {row.overallDiscountPct}%
                            </span>
                          )}
                          {row.isAbnormal && (!isAlert || row.abnormalType) && (
                            <span
                              title={row.abnormalNote}
                              className="max-w-full truncate rounded-full bg-rose-50 px-1.5 py-0.5 text-[11px] font-medium text-[#BE123C]"
                            >
                              {row.abnormalType || '异常'}
                            </span>
                          )}
                          {isAlert && <ContractWarning row={row} />}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-1.5 py-2.5 text-right xl:px-2.5">
                        <span title={`¥${(row.amount || 0).toLocaleString('zh-CN')}`}>
                          <AmountCell
                            value={Number(money.value)}
                            unit={money.unit}
                            decimals={money.value.split('.')[1]?.length ?? 0}
                            className="text-[13px]"
                          />
                        </span>
                        {financeEnabled && (
                          <div className="mt-0.5 text-[10.5px] font-medium tabular-nums text-[#0F8A5F] lg:hidden">
                            已收 {recPct}%
                          </div>
                        )}
                        {purchaseEnabled && (
                          <div className="mt-1 hidden text-[11px] tabular-nums text-slate-500 lg:block">
                            {!row.linkedPurchaseCode && purchaseVal == null ? '未关联采购'
                              : canUnmaskAmount && purchaseVal == null ? '采购金额待确认'
                              : '采 ' + purchaseAmountLabel(purchaseVal)}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-1.5 py-2.5 xl:px-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge value={node} />
                          <span className="text-[11px] font-semibold tabular-nums text-slate-500 xl:hidden">
                            {row.progress ?? 10}%
                          </span>
                        </div>
                        <div className="mt-1.5 hidden xl:block">
                          <ProgressBar value={row.progress ?? 10} widthClass="w-14" tone={node === '已完成' ? 'emerald' : 'brand'} />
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
                          <div className="min-w-[88px] xl:min-w-[106px]">
                            <div className="flex items-baseline justify-between gap-2 font-semibold tabular-nums text-slate-800">
                              <span>{compactMoney(row.receivedAmount || 0)}</span>
                              <span className="text-[11px] font-normal text-slate-500">
                                {recPct}%
                              </span>
                            </div>
                            <div className="mt-1 [&>div]:!flex">
                              <ProgressBar
                                value={recPct}
                                showLabel={false}
                                widthClass="w-full"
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
                      <td className="hidden whitespace-nowrap px-2.5 py-2.5 xl:table-cell">
                        {erpEnabled ? renderSyncState(row) : <StatusBadge value={row.businessType || '自产'} />}
                      </td>
                      <td
                        className="sticky right-0 bg-white whitespace-nowrap group-hover:bg-[#F5F8FF] lg:static lg:bg-transparent py-2.5 pl-1.5 pr-3.5 text-right xl:pl-2 xl:pr-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {!financeTab && (
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              title={`审核 ${row.code}`}
                              onClick={() => setReviewContract(row)}
                              className="min-h-8 rounded-lg px-2 text-xs font-medium text-[#1D46B8] transition hover:bg-[#EEF3FF] active:scale-[0.98] xl:px-2.5"
                            >
                              审核
                            </button>
                          )}
                          {!financeTab && (
                            <button
                              type="button"
                              aria-haspopup="dialog"
                              title={isSigned ? '查看签章合同' : '查看制式合同与用印'}
                              onClick={() => setPreviewContractId(row.id)}
                              className="inline-flex min-h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                            >
                              <FileCheck2 className="hidden h-3.5 w-3.5 xl:block" />
                              制式
                            </button>
                          )}
                          <ActionPill title={`${action} · ${row.title}`} className="min-h-8" onClick={() => openContractDrawer(row, financeTab || 'main')}>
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
        {!listPending && filtered.length > 0 && (
          <TableFooter
            total={tabCounts.all}
            filteredTotal={filtered.length}
            summaryMetrics={[
              { label: '合同总额', value: compactMoney(metrics.totalSales), tone: 'brand' },
              ...(financeEnabled
                ? [{ label: '回款率', value: `${metrics.collectionRate}%`, tone: 'emerald' as const }]
                : [{ label: '已完成', value: `${metrics.doneCount} 份`, tone: 'emerald' as const }]),
            ]}
          />
        )}
      </DataTableCard>

      {/* 销售合同履约抽屉 */}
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
                aria-label="审核 / 驳回"
                aria-haspopup="dialog"
                onClick={() => setReviewContract(activeContract)}
                className="oa-btn-ghost min-h-8 px-2 text-xs text-[#2356D8] sm:px-2.5"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span className="sm:hidden">审核</span>
                <span className="hidden sm:inline">审核 / 驳回</span>
              </button>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={activeSeal ? '查看签章合同' : '查看制式合同与用印'}
                onClick={() => setPreviewContractId(activeContract.id)}
                className="oa-btn-ghost min-h-8 px-2 text-xs sm:px-2.5"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-[#2356D8]" />
                <span className="sm:hidden">{activeSeal ? '签章' : '制式'}</span>
                <span className="hidden sm:inline">
                  {activeSeal ? '查看签章合同' : '制式合同与用印'}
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
            const sending = urging[urgeKey];
            const canPurchase = purchaseEnabled && canUnmaskAmount && approved && !isCompleted;
            if (API_MODE === 'remote' && !canPurchase && !nextStage) return null;
            return (
              <div className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  {canPurchase && (
                    <button
                      type="button"
                      onClick={() => launchContractWorkflow('wf_purchase_contract', activeContract)}
                      className="oa-btn-ghost min-h-9 flex-1 justify-center text-xs sm:flex-none"
                    >
                      <ShoppingCart className="h-3.5 w-3.5" />
                      下发采购
                    </button>
                  )}
                  {nextStage && (
                    <button
                      type="button"
                      disabled={sending}
                      aria-busy={sending}
                      onClick={() => handleUrgeNode(activeContract, curNode, activeContract.owner)}
                      className="oa-btn-ghost min-h-9 flex-1 justify-center text-xs sm:flex-none"
                    >
                      {sending
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                        : <BellRing className="h-3.5 w-3.5 text-[#2356D8]" />}
                      {sending ? '发送中' : urgedMap[urgeKey] ? `已催办 ${urgedMap[urgeKey]}` : `催办${curNode}`}
                    </button>
                  )}
                </div>
                <div className={API_MODE === 'remote' ? 'hidden sm:block' : 'flex items-center gap-2'}>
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
            const gaugeValue = financeEnabled ? recPct : activeContract.progress ?? 10;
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
                  cr.id === r.id || cr.returnNo === r.code ||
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
            <div ref={drawerContentRef} className="space-y-3 text-xs sm:space-y-4 [&_button:focus-visible]:outline-[#2356D8]">
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
                <div className="flex flex-col gap-3 px-3.5 py-3 sm:px-5 sm:py-4 md:flex-row md:items-center md:gap-4">
                  <div className="flex min-w-0 items-center gap-3 md:w-[38%] md:shrink-0">
                    <RingGauge
                      value={gaugeValue}
                      size={isMobile ? 48 : 64}
                      strokeWidth={isMobile ? 5 : 6}
                      color={gaugeValue >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel={gaugeLabel}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-slate-500">合同含税总额</div>
                      <div className="mt-0.5 break-all text-[15px] font-semibold tabular-nums text-slate-900 sm:text-base">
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
                            aria-haspopup="dialog"
                            onClick={() => setPreviewContractId(activeContract.id)}
                            className="inline-flex min-h-7 items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#DCE7FE]"
                          >
                            {activeProfile.contractTemplateMode === 'party_a_custom' ? '查看制式合同' : '待电子用印'}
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

                  <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-3 border-t border-[#EDF2F7] pt-3 sm:grid-cols-4 md:grid-cols-2 md:border-l md:border-t-0 md:pl-5 md:pt-0">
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
                            label: '待收金额',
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
                        <div className="text-[11px] font-medium text-slate-500">{it.label}</div>
                        <div className="mt-1 break-words text-xs font-semibold text-slate-900">{it.value}</div>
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

                {detailError ? (
                  <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] px-4 py-2 text-slate-700">
                    <span className="inline-flex items-center gap-2">
                      <AlertCircle className="h-4 w-4 text-[#DC2626]" />
                      履约明细加载失败
                    </span>
                    <button type="button" onClick={() => setReloadSeq((n) => n + 1)} className="oa-btn-subtle min-h-8">
                      <RefreshCw className="h-3.5 w-3.5" />
                      重试
                    </button>
                  </div>
                ) : detailLoading && !remoteFulfillment ? (
                  <div role="status" className="flex min-h-10 items-center gap-2 border-t border-[#EDF2F7] px-4 text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                    正在加载履约明细
                  </div>
                ) : activeChecklist.length > 0 && (() => {
                  const doneCount = activeChecklist.filter((c) => c.done).length;
                  return (
                    <div className="border-t border-[#EDF2F7]">
                      <button
                        type="button"
                        onClick={() => setChecklistOpen((v) => !v)}
                        aria-expanded={checklistOpen}
                        aria-controls={`${boardId}-checklist`}
                        className="flex min-h-10 w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs transition-colors hover:bg-[#F7F9FC] focus-visible:-outline-offset-2 sm:px-5"
                      >
                        <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                          <CheckCircle2 className={`h-4 w-4 ${doneCount === activeChecklist.length ? 'text-[#0F8A5F]' : 'text-[#2356D8]'}`} />
                          履约清单
                          <span className="font-medium tabular-nums text-slate-500">{doneCount}/{activeChecklist.length}</span>
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-500">
                          {checklistOpen ? '收起' : '展开'}
                          <ChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 motion-reduce:transition-none ${checklistOpen ? 'rotate-180' : ''}`} />
                        </span>
                      </button>
                      <AnimatePresence initial={false}>
                        {checklistOpen && (
                          <motion.div
                            id={`${boardId}-checklist`}
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={disclosureTransition}
                            className="overflow-hidden"
                          >
                            <div className="grid grid-cols-1 gap-x-6 gap-y-1 border-t border-[#EDF2F7] px-3.5 py-2 sm:grid-cols-2 sm:px-5 md:grid-cols-3">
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
                                        已完成
                                      </span>
                                    ) : urgedTime ? (
                                      <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                                        已催 {urgedTime}
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        aria-label={`催办${act.label}`}
                                        disabled={urging[urgeKey]}
                                        aria-busy={urging[urgeKey]}
                                        onClick={() => handleUrgeNode(activeContract, act.label, act.owner)}
                                        className="min-h-8 shrink-0 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#2356D8] transition hover:bg-[#DCE7FE] disabled:opacity-60"
                                      >
                                        {urging[urgeKey] ? '发送中' : '催办'}
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })()}
              </div>

              <DrawerSection noPadding>
                <div className="border-b border-[#EDF2F7] bg-[#F7F9FC]">
                  <div role="group" aria-label="履约明细" className="flex flex-nowrap items-center gap-1 overflow-x-auto p-2">
                    {detailTabs.map((t, index) => {
                      const cnt = tabBadgeCount(t.id);
                      const active = detailTab === t.id;
                      return (
                        <button
                          key={t.id}
                          ref={active ? activeTabBtnRef : undefined}
                          type="button"
                          aria-pressed={active}
                          aria-controls={`${boardId}-detail`}
                          onKeyDown={(event) => onDetailTabKeyDown(event, index)}
                          onClick={() => setDetailTab(t.id)}
                          className={`relative inline-flex min-h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 sm:min-h-8 ${
                            active ? 'text-white' : 'text-slate-600 hover:bg-white hover:text-[#1D46B8]'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId={`${boardId}-detail-tab`}
                              transition={disclosureTransition}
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
                </div>

                <div id={`${boardId}-detail`} aria-busy={detailLoading} className="p-3.5 sm:p-5">
                  {!approved && ['payment', 'invoice', 'return', 'inbound', 'outbound', 'purchase'].includes(detailTab) && (
                    <div className="mb-3 flex items-center gap-1.5 text-xs font-medium text-[#B45309]">
                      <Lock className="h-3.5 w-3.5" />
                      合同审批通过后可办理
                    </div>
                  )}
                  <AnimatePresence initial={false} mode="wait">
                    {unavailableDetail && detailTab !== 'main' ? (
                      detailLoading ? <div key="loading" className="oa-skeleton h-24 rounded-lg" /> : null
                    ) : <motion.div
                      key={detailTab}
                      initial={{ opacity: 0, y: reduceMotion ? 0 : 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: reduceMotion ? 0 : -4 }}
                      transition={{ duration: reduceMotion ? 0 : 0.12, ease: EASE_OUT }}
                    >
                      {detailTab === 'main' && (
                        <div className="space-y-4">
                          {/* 客户与品牌、综合折扣概览条 */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3 text-xs">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5 break-words">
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
                                value: renderContractCode(activeContract.code),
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
                                    name={activeContract.commerceHandlerName || activeContract.owner || '未分配'}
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
                              <div tabIndex={0} role="region" aria-label="合同产品明细" className="overflow-x-auto focus-visible:outline-[#2356D8]">
                                <table className="oa-table w-full min-w-[540px] text-xs">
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
                                当前合同含税销售额 ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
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
                                    disabled={!approved || submittingPay}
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
                                    className="min-h-8 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8] hover:bg-[#DCE7FE] disabled:opacity-50"
                                  >
                                    30% 节点款
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!approved || submittingPay}
                                    onClick={() => setPayAmount(String(activeRemaining))}
                                    className="min-h-8 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F] hover:bg-emerald-100 disabled:opacity-50"
                                  >
                                    全额结清
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12 sm:gap-2">
                                <input
                                  ref={payInputRef}
                                  type="number"
                                  aria-label="核销金额（元）"
                                  aria-invalid={Boolean(payValidation && !payValidation.ok)}
                                  aria-describedby={payValidation && !payValidation.ok ? `${boardId}-pay-error` : undefined}
                                  disabled={!approved || submittingPay}
                                  inputMode="decimal"
                                  step="0.01"
                                  min={0}
                                  max={activeRemaining}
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
                                  aria-label="银行回单流水号"
                                  disabled={!approved || submittingPay}
                                  value={payBankNo}
                                  onChange={(e) => setPayBankNo(e.target.value)}
                                  placeholder="银行回单流水号"
                                  className="oa-input h-9 py-1 font-mono text-[13px] sm:col-span-3 sm:h-8 sm:text-xs"
                                />
                                <input
                                  aria-label="核销备注"
                                  disabled={!approved || submittingPay}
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
                                  aria-busy={submittingPay}
                                  className="oa-btn-brand h-9 justify-center px-2 text-xs active:scale-[0.98] sm:col-span-2 sm:h-8"
                                >
                                  {submittingPay && <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />}
                                  <span>{submittingPay ? '核销中' : '确认核销'}</span>
                                </button>
                              </div>

                              {/* 超额实时拦截警示条 */}
                              {payValidation && !payValidation.ok && (
                                <div role="alert" id={`${boardId}-pay-error`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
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
                              已全额核销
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
                                  关联采购单（{orders.length}）
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setSplitModalOpen(true)}
                                    className="oa-btn-brand h-8 px-3 text-xs"
                                  >
                                    <Layers className="h-3.5 w-3.5" />
                                    拆分采购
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
                                  ? '本合同无需采购'
                                  : '暂无关联采购单'}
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
                          {approved && API_MODE === 'remote' && !selectedOrder && (
                            <div role="status" className="flex items-center gap-1.5 text-slate-600">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                              {eligibleOrders.length ? '请先选择采购订单' : '暂无待入库的采购订单'}
                            </div>
                          )}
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
                                disabled={!approved || submittingExec}
                                size="small"
                                className="oa-antd-select-xs w-full"
                                value={inboundWarehouse}
                                onChange={setInboundWarehouse}
                                options={WAREHOUSE_OPTIONS.map((wh) => ({ value: wh, label: wh }))}
                              />
                            </div>
                            <input
                              aria-label="验货备注"
                              disabled={!approved || submittingExec}
                              value={execRemarkInput}
                              onChange={(e) => setExecRemarkInput(e.target.value)}
                              placeholder="验货备注"
                              className="oa-input h-10 py-1 text-[13px] sm:col-span-6 sm:h-8 sm:text-xs"
                            />
                            <button
                              type="button"
                              disabled={!approved || submittingExec || inboundSns.length === 0 || (API_MODE === 'remote' && !selectedOrder)}
                              onClick={handleSubmitInbound}
                              aria-busy={submittingExec}
                              className="oa-btn-brand h-10 justify-center px-2 text-xs active:scale-[0.98] sm:col-span-2 sm:h-8"
                            >
                              {submittingExec ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <PackageCheck className="h-3.5 w-3.5" />
                              )}
                              <span>{submittingExec ? '登记中' : '登记入库'}</span>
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
                                  aria-label="销项开票金额（元）"
                                  aria-invalid={Boolean(invoiceValidation && !invoiceValidation.ok)}
                                  aria-describedby={invoiceValidation && !invoiceValidation.ok ? `${boardId}-invoice-error` : undefined}
                                  disabled={!approved || saving}
                                  inputMode="decimal"
                                  step="0.01"
                                  min={0}
                                  max={activeRemainInvoice}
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
                                    disabled={!approved || saving}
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
                                  aria-label="发票号码"
                                  disabled={!approved || saving}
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
                                  aria-busy={saving}
                                  className="oa-btn-brand h-10 justify-center px-2 text-xs active:scale-[0.98] sm:col-span-2 sm:h-8"
                                >
                                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />}
                                  <span>{saving ? '登记中' : '登记开票'}</span>
                                </button>
                                <input
                                  aria-label="开票备注"
                                  disabled={!approved || saving}
                                  value={invoiceRemarkInput}
                                  onChange={(e) => setInvoiceRemarkInput(e.target.value)}
                                  placeholder="开票备注"
                                  className="oa-input h-10 py-1 text-[13px] sm:col-span-12 sm:h-8 sm:text-xs"
                                />
                              </div>

                              {/* 开票超额实时校验拦截 */}
                              {invoiceValidation && !invoiceValidation.ok && (
                                <div role="alert" id={`${boardId}-invoice-error`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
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
                              已全额开票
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
                              aria-label="退货产品名称"
                              disabled={!approved || saving}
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
                              aria-label="退货数量"
                              disabled={!approved || saving}
                              value={returnQtyInput}
                              onChange={(e) => setReturnQtyInput(e.target.value)}
                              placeholder="数量"
                              className="oa-input h-9 py-1 text-xs tabular-nums sm:col-span-2 sm:h-8"
                            />
                            <input
                              type="number"
                              aria-label="退款金额（元）"
                              aria-invalid={invalidReturn}
                              aria-describedby={invalidReturn ? `${boardId}-return-error` : undefined}
                              disabled={!approved || saving}
                              inputMode="decimal"
                              step="0.01"
                              min={0}
                              max={activeContract.amount}
                              value={returnAmountInput}
                              onChange={(e) => setReturnAmountInput(e.target.value)}
                              placeholder="退款金额（元）"
                              className={`oa-input h-9 py-1 text-xs tabular-nums sm:col-span-3 sm:h-8 ${
                                invalidReturn
                                  ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                  : ''
                              }`}
                            />
                            <input
                              aria-label="退回 SN 码"
                              disabled={!approved || saving}
                              value={returnSnInput}
                              onChange={(e) => setReturnSnInput(e.target.value)}
                              placeholder="退回 SN 码（选填）"
                              className="oa-input h-9 py-1 font-mono text-xs sm:col-span-3 sm:h-8"
                            />
                            <input
                              aria-label="退货原因与红字说明"
                              disabled={!approved || saving}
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
                              aria-busy={saving}
                              className="oa-btn-ghost h-9 justify-center border-rose-200 text-[#BE123C] hover:bg-rose-50/50 active:scale-[0.98] sm:col-span-3 sm:h-8"
                            >
                              {saving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="h-3.5 w-3.5" />
                              )}
                              <span>{saving ? '登记中' : '新建退货单'}</span>
                            </button>
                          </div>

                          {invalidReturn && (
                            <div role="alert" id={`${boardId}-return-error`} className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-[#BE123C]">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              {returnExceedsTotal
                                ? `退货金额不能超过合同总额 ¥${(activeContract.amount || 0).toLocaleString('zh-CN')}`
                                : '请输入大于 0 的退款金额'}
                            </div>
                          )}

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {returnsLoading ? (
                              <div role="status" className="py-6 text-center text-slate-500">正在加载退货记录</div>
                            ) : contractReturns.length === 0 && returnList.length === 0 ? (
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
                                          {ret.productName ? `${ret.productName} × ${ret.quantity}` : '销售退还'}
                                        </span>
                                        <StatusBadge value={ret.status} />
                                      </div>
                                      <div className="mt-0.5 break-all text-[11px] text-slate-500">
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
                              {activeContract.deliveryAddress || '暂无收货地址'}
                            </div>
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <input
                                aria-label="新收货地址与签收联系人"
                                value={addressDraft}
                                onChange={(e) => setAddressDraft(e.target.value)}
                                disabled={lockedAddr || saving}
                                placeholder={
                                  lockedAddr ? '进入采购后不可修改收货地址' : '输入新收货地址与签收联系人'
                                }
                                className="oa-input h-10 flex-1 py-1 text-[13px] disabled:cursor-not-allowed disabled:bg-slate-100 sm:h-8 sm:text-xs"
                              />
                              <button
                                type="button"
                                disabled={lockedAddr || saving || !addressDraft.trim()}
                                onClick={async () => {
                                  if (API_MODE === 'remote') {
                                    setSaving(true);
                                    try {
                                      await changeContractAddress(activeContract.id, addressDraft.trim());
                                      setReloadSeq((n) => n + 1);
                                      pushToast('收货地址已保存', 'success');
                                      setAddressDraft('');
                                    } catch (err) {
                                      pushToast(err instanceof Error ? err.message : '收货地址保存失败', 'error');
                                    } finally {
                                      setSaving(false);
                                    }
                                    return;
                                  }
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
                                  pushToast('收货地址已保存', 'success');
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
                    </motion.div>}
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
