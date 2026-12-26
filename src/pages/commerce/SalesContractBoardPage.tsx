import { VerificationHistory } from '@/components/commerce/VerificationHistory';
import { ContractApprovalModal } from '@/components/commerce/ContractApprovalModal';
import { generateIdempotencyKey, registerReturn, saleApproved } from '@/services/api/commerce.api';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  FileCheck2,
  FileSignature,
  Lock,
  MapPin,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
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
  CONTRACT_STAGE_NODES,
  computeWarrantyEndDate,
  createInboundOrder,
  createInvoice,
  createOutboundWithSn,
  createReceiptVerification,
  extractRemoteSealSnapshot,
  formatContractDate,
  getPersistedSealSnapshot,
  getSalesContractFulfillment,
  getVisibleContractTabs,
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
} from '@/services/api/commerce.api';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { API_MODE } from '@/services/http';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { ContractExecRecord, HubRow } from '@/types/oa';
import { getTodayStr } from '@/utils/date';

const WARRANTY_YEAR_OPTIONS = [1, 2, 3, 5] as const;
const WAREHOUSE_OPTIONS = ['深圳总部主仓', '华东分仓', '项目直发仓'] as const;
const INVOICE_TYPE_OPTIONS = ['数电专票 13%', '数电专票 6%', '电子普票'] as const;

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

  const [topTab, setTopTab] = useState<'总览' | '账期合同' | '7天临期/超期预警'>('总览');
  const [stageNodeFilter, setStageNodeFilter] = useState<string>('全部');
  const [bizFilter, setBizFilter] = useState<'全部' | '自产' | '过单'>('全部');
  const [erpFilter, setErpFilter] = useState<'全部' | '已同步' | '待同步'>('全部');
  const [showFinanceSummary, setShowFinanceSummary] = useState(false);
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebouncedValue(keyword, 220);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<ContractSubTab>('main');
  const [previewContractId, setPreviewContractId] = useState<string | null>(null);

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
  const [saving, setSaving] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);

  // 收款核销
  const [payAmount, setPayAmount] = useState('');
  const [payBankNo, setPayBankNo] = useState('');
  const [payRemark, setPayRemark] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  // 入库 / 出库（含 SN 与维保年限）
  const [inboundWarehouse, setInboundWarehouse] = useState<string>(WAREHOUSE_OPTIONS[0]);
  const [stockOrderId, setStockOrderId] = useState('');
  const [execSnInput, setExecSnInput] = useState('');
  const [outboundWarrantyYears, setOutboundWarrantyYears] = useState<number>(3);
  const [outboundLogisticsNo, setOutboundLogisticsNo] = useState('');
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

  const contracts = API_MODE === 'remote' ? remoteContracts ?? [] : storeContracts;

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
      topTab === '总览' &&
      stageNodeFilter === '全部' &&
      bizFilter === '全部' &&
      effectiveErpFilter === '全部' &&
      trimmedKeyword === '';

    void (async () => {
      try {
        const res = await listSalesContracts(
          {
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
    topTab,
    stageNodeFilter,
    bizFilter,
    effectiveErpFilter,
    debouncedKeyword,
    reloadSeq,
  ]);

  // 若套餐开关关闭当前激活页签，自动回到主信息
  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === detailTab)) {
      setDetailTab('main');
    }
  }, [visibleTabs, detailTab]);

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
      ? contracts
      : contracts.filter((row) => {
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

  const activeContract = useMemo(
    () =>
      contracts.find((c) => c.id === activeId) ||
      (remoteFulfillment?.contract && remoteFulfillment.contract.id === activeId
        ? remoteFulfillment.contract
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
    if (API_MODE === 'remote') return setApproval({ purchase: templateCode === 'wf_purchase_contract', sale: row });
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
    setActiveId(row.id);
    setDetailTab(visibleTabs.some((t) => t.id === initialTab) ? initialTab : 'main');
    setPayAmount('');
    setPayBankNo('');
    setPayRemark('');
    setStockOrderId('');
    setExecSnInput('');
    setOutboundLogisticsNo('');
    setExecRemarkInput('');
    setInvoiceAmountInput('');
    setInvoiceNo('');
    setInvoiceRemarkInput('');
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
  const orders = remoteFulfillment?.purchaseOrders ?? (linkedPurchase ? [linkedPurchase] : []);
  const eligibleOrders = orders.filter(order => order.status === (detailTab === 'inbound' ? '待入库' : '待出库'));
  const selectedOrder = eligibleOrders.length === 1 ? eligibleOrders[0] : eligibleOrders.find(o => o.id === stockOrderId);
  const orderPicker = API_MODE === 'remote' && eligibleOrders.length > 0 && (
    <select
      aria-label="采购订单"
      className="oa-input h-8 text-xs"
      value={selectedOrder?.id ?? ''}
      onChange={event => { setStockOrderId(event.target.value); setExecSnInput(''); }}
    >
      <option value="" disabled>选择采购订单</option>
      {eligibleOrders.map(order => <option key={order.id} value={order.id}>{order.code} · {order.customer}</option>)}
    </select>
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
    setSubmittingExec(true);
    try {
      const codes = parseSnCodes(execSnInput);
      const res = await createInboundOrder({
        contractId: activeContract.id,
        hub: 'salesContracts',
        contractCode: activeContract.code,
        customerName: activeContract.customer,
        brand: activeContract.brand,
        purchaseOrderId: selectedOrder?.id,
        productName: selectedOrder?.title || activeContract.title,
        warehouse: inboundWarehouse,
        snCodes: codes,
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
      setExecSnInput('');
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

  const handleSubmitOutbound = async () => {
    if (!activeContract) return;
    const codes = parseSnCodes(execSnInput);
    if (codes.length === 0) {
      pushToast('请输入至少一个设备 SN 码后再登记出库', 'warning');
      return;
    }
    setSubmittingExec(true);
    try {
      const res = await createOutboundWithSn({
        contractId: activeContract.id,
        hub: 'salesContracts',
        contractCode: activeContract.code,
        customerName: activeContract.customer,
        brand: activeContract.brand,
        purchaseOrderId: selectedOrder?.id,
        productName: selectedOrder?.title || activeContract.title,
        snCodes: codes,
        warrantyYears: outboundWarrantyYears,
        logisticsNo: outboundLogisticsNo,
        remark: execRemarkInput,
        operator: user?.name,
      });
      if (API_MODE !== 'remote') addContractExecRecord('salesContracts', activeContract.id, {
        kind: 'outbound',
        code: res.data.record.code,
        date: res.data.record.date,
        snCodes: res.data.record.snCodes,
        remark: res.data.record.remark,
      });
      if (API_MODE !== 'remote') res.data.syncedAssets.forEach((asset, idx) => {
        window.setTimeout(() => {
          addCustomerAsset(asset);
        }, idx * 8);
      });
      setExecSnInput('');
      setOutboundLogisticsNo('');
      setExecRemarkInput('');
      if (API_MODE === 'remote') {
        pushToast('已登记', 'success');
        setReloadSeq((n) => n + 1);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '出库登记失败', 'error');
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

  const warrantyPreviewEnd = useMemo(
    () => computeWarrantyEndDate(getTodayStr(), outboundWarrantyYears),
    [outboundWarrantyYears]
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
      {/* 顶部 4 栏经营指标带 */}
      <MetricBand cols={4}>
        <MetricTile
          label="销售合同总额"
          value={`¥${(metrics.totalSales / 10000).toFixed(1)}`}
          unit={`万 · ${filtered.length} 份`}
          icon={<FileSignature className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        {purchaseEnabled ? (
          <MetricTile
            label="关联采购成本"
            value={canUnmaskAmount ? (metrics.costCount ? '¥' + (metrics.totalPurchase / 10000).toFixed(1) : '—') : '¥ **.*'}
            unit={canUnmaskAmount
              ? (metrics.costCount ? '万 · 已计入 ' + metrics.costCount + '/' + filtered.length + ' 份合同' : '暂无已审批采购')
              : '底价已隐藏'}
            icon={canUnmaskAmount ? <ShoppingCart className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
            tone="amber"
          />
        ) : (
          <MetricTile
            label="合同履约完成率"
            value={`${filtered.length ? Math.round((metrics.doneCount / filtered.length) * 100) : 0}%`}
            unit={`已完成 ${metrics.doneCount}/${filtered.length}`}
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="emerald"
            progress={filtered.length ? Math.round((metrics.doneCount / filtered.length) * 100) : 0}
          />
        )}
        {financeEnabled ? (
          <MetricTile
            label="已核销回款"
            value={`¥${(metrics.totalReceived / 10000).toFixed(1)}`}
            unit={`万 · 待收 ¥${(metrics.unreceived / 10000).toFixed(1)}万`}
            icon={<Wallet className="h-3.5 w-3.5" />}
            tone="emerald"
            progress={metrics.collectionRate}
          />
        ) : (
          <MetricTile
            label="电子用印归档"
            value={`${metrics.sealedCount}/${filtered.length}`}
            unit="已加盖电子章"
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            tone="brand"
          />
        )}
        {erpEnabled ? (
          <MetricTile
            label="ERP / 财务同步"
            value={`${metrics.syncedCount}/${filtered.length}`}
            unit="已同步"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            tone="brand"
          />
        ) : (
          <MetricTile
            label="临期与超期预警"
            value={tabCounts.alert}
            unit="份待处理"
            icon={<AlertCircle className="h-3.5 w-3.5" />}
            tone={tabCounts.alert > 0 ? 'rose' : 'emerald'}
            onClick={() => setTopTab('7天临期/超期预警')}
          />
        )}
      </MetricBand>

      {/* 在途订单 7 节点进度条（点击精准筛选） */}
      <div className="px-4 pb-3 lg:px-6">
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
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
              className="inline-flex items-center gap-1 rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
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
                transition={{ duration: 0.2 }}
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

          {/* 7 节点贯通式交互进度卡 */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {CONTRACT_STAGE_NODES.map((node, i) => {
              const st = stageCounts[node.key] || { count: 0, amount: 0 };
              const active = stageNodeFilter === node.key;
              const isLast = i === CONTRACT_STAGE_NODES.length - 1;
              return (
                <button
                  key={node.key}
                  type="button"
                  onClick={() => setStageNodeFilter((cur) => (cur === node.key ? '全部' : node.key))}
                  className={`group relative overflow-hidden rounded-lg border px-3 py-2.5 text-left transition-all duration-150 ${
                    active
                      ? 'border-[#2356D8] bg-[#EEF3FF] shadow-[0_2px_10px_rgba(35,86,216,0.12)]'
                      : 'border-[#E2E8F0] bg-[#FAFBFD] hover:border-[#9BB8FD] hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px]">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`flex h-4 w-4 items-center justify-center rounded-full text-[9.5px] font-bold tabular-nums ${
                          active
                            ? 'bg-[#2356D8] text-white'
                            : isLast && st.count > 0
                            ? 'bg-emerald-100 text-[#0F8A5F]'
                            : 'bg-[#E8EDF5] text-slate-500'
                        }`}
                      >
                        {i + 1}
                      </span>
                      <span className={active ? 'font-bold text-[#1D46B8]' : 'font-semibold text-slate-700'}>
                        {node.label}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-slate-400">
                      {node.pct}%
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between tabular-nums">
                    <span
                      className={`text-[17px] font-bold leading-none ${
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
                    className={`absolute bottom-0 left-0 h-[2.5px] transition-all duration-200 ${
                      active
                        ? 'w-full bg-[#2356D8]'
                        : st.count > 0
                        ? isLast
                          ? 'w-full bg-[#0F8A5F]/45'
                          : 'w-2/5 bg-[#2356D8]/25 group-hover:w-full group-hover:bg-[#2356D8]/50'
                        : 'w-0 bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 单行筛选与操作工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <SegmentedTabs
            layoutId="sc-top-tabs"
            value={topTab}
            onChange={(v) => setTopTab(v as typeof topTab)}
            options={[
              { value: '总览', label: '总览', count: tabCounts.all },
              { value: '账期合同', label: '账期合同', count: tabCounts.credit },
              { value: '7天临期/超期预警', label: '7天临期与超期预警', count: tabCounts.alert },
            ]}
          />
          <div className="inline-flex items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs">
            {(['全部', '自产', '过单'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setBizFilter(opt)}
                className={`rounded-md px-2.5 py-1 text-[11.5px] transition ${
                  bizFilter === opt
                    ? 'bg-white font-semibold text-[#1D46B8] shadow-sm ring-1 ring-[#C7D8FE]'
                    : 'font-medium text-slate-500 hover:text-slate-800'
                }`}
              >
                {opt === '全部' ? '全部性质' : opt}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {erpEnabled && (
            <div className="relative">
              <select
                value={erpFilter}
                onChange={(e) => setErpFilter(e.target.value as typeof erpFilter)}
                className="h-8 appearance-none rounded-lg border border-[#CBD5E1] bg-white pl-3 pr-8 text-xs font-medium text-slate-700 outline-none transition hover:border-[#94A3B8] focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/15"
              >
                <option value="全部">ERP 全部</option>
                <option value="已同步">ERP 已同步</option>
                <option value="待同步">ERP 待同步</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            </div>
          )}
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="合同号、采购单号、客户"
            widthClass="w-48"
          />
          {financeTab ? onSwitchInvoice && (
            <button type="button" onClick={onSwitchInvoice} className="oa-btn-ghost h-8 text-xs">
              切换至进项开票
            </button>
          ) : (
            <button
              type="button"
              onClick={() => launchContractWorkflow('wf_sales_contract')}
              className="oa-btn-brand h-8 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增销售合同
            </button>
          )}
        </div>
      </FilterToolbar>

      {/* 销售合同列表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-[880px] text-xs">
            <thead>
              <tr>
                <SortableTh
                  label="销售合同与品牌"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-4 pr-2"
                />
                <th className="px-2.5 py-2.5">客户与负责人</th>
                <SortableTh
                  label={purchaseEnabled ? '合同 / 采购额' : '合同金额'}
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className="px-2.5"
                />
                <SortableTh
                  label="履约节点"
                  sortKey="progress"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-2.5"
                />
                <th className="whitespace-nowrap px-2.5 py-2.5">
                  {financeEnabled ? '回款进度' : '签约日期'}
                </th>
                <th className="whitespace-nowrap px-2.5 py-2.5">
                  {erpEnabled ? 'ERP / 财务' : '业务性质'}
                </th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={7}
                  title={API_MODE === 'remote' && remoteContracts === null ? '加载中…' : '暂无符合条件的销售合同'}
                  onReset={() => {
                    setTopTab('总览');
                    setStageNodeFilter('全部');
                    setBizFilter('全部');
                    setErpFilter('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filtered.map((row) => {
                  const recPct = row.amount
                    ? Math.min(100, Math.round(((row.receivedAmount || 0) / row.amount) * 100))
                    : 0;
                  const node = row.contractStageNode || '待采购';
                  const isAlert = isAlertContractRow(row);
                  const isSigned = Boolean(sealMap[row.id]);
                  const purchaseVal = row.purchaseAmount;

                  return (
                    <tr
                      key={row.id}
                      onClick={() => openContractDrawer(row, financeTab || 'main')}
                      className={`oa-row group cursor-pointer ${isAlert ? 'oa-row-danger' : ''}`}
                    >
                      <td className="max-w-[260px] pl-4 pr-2 py-2.5">
                        <div
                          className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]"
                          title={row.title}
                        >
                          {row.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          {row.brand && <VendorLogo brand={row.brand} size="xs" variant="pill" />}
                          {purchaseEnabled && row.linkedPurchaseCode && (
                            <span className="whitespace-nowrap rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                              采 {row.linkedPurchaseCode.slice(-4)}
                            </span>
                          )}
                          {isSigned && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/70">
                              <ShieldCheck className="h-2.5 w-2.5" />
                              已用印
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[190px] px-2.5 py-2.5 text-slate-700">
                        <div className="truncate font-medium text-slate-800" title={row.customer}>
                          {row.customer}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <AvatarChip name={row.owner} showName size="sm" />
                          {isAlert && (
                            <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#BE123C] ring-1 ring-rose-200">
                              临期预警
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        <AmountCell
                          value={Number(((row.amount || 0) / 10000).toFixed(1))}
                          unit="万"
                          decimals={1}
                        />
                        {purchaseEnabled && (
                          <div className="mt-0.5 text-[10.5px] tabular-nums text-slate-400">
                            {!row.linkedPurchaseCode && purchaseVal == null ? '未关联采购'
                              : canUnmaskAmount && purchaseVal == null ? '采购金额待确认'
                              : '采 ' + maskMoneyText(purchaseVal, canUnmaskAmount, 'wan')}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5">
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
                          <ProgressBar
                            value={row.progress || 10}
                            widthClass="w-10"
                            tone={node === '已完成' ? 'emerald' : 'brand'}
                          />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        {financeEnabled ? (
                          <>
                            <div className="font-semibold tabular-nums text-slate-800">
                              ¥{((row.receivedAmount || 0) / 10000).toFixed(1)}万
                              <span className="ml-1 text-[10.5px] font-normal text-slate-400">
                                {recPct}%
                              </span>
                            </div>
                            <div className="mt-1">
                              <ProgressBar
                                value={recPct}
                                showLabel={false}
                                widthClass="w-16"
                                tone={recPct >= 100 ? 'emerald' : recPct >= 50 ? 'brand' : 'amber'}
                              />
                            </div>
                          </>
                        ) : (
                          <span className="tabular-nums text-slate-600">
                            {formatContractDate(row.date, 'iso', '-')}
                          </span>
                        )}
                      </td>
                      <td
                        className="whitespace-nowrap px-2.5 py-2.5"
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
                        className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {!financeTab && <button
                            type="button"
                            onClick={() => setPreviewContractId(row.id)}
                            className="rounded-full px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-[#EDF2F7] hover:text-[#2356D8]"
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
        headerExtra={
          activeContract ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewContractId(activeContract.id)}
                className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-[#2356D8]" />
                {activeSeal ? '查看签章合同' : '制式合同/用印'}
              </button>
              {erpEnabled && API_MODE !== 'remote' && (
                <button
                  type="button"
                  onClick={() => syncContractToErp(activeContract.id, 'salesContracts')}
                  className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
                  {activeContract.erpSynced ? '重推 ERP' : '同步 ERP'}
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
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {purchaseEnabled && canUnmaskAmount && approved && !isCompleted && (
                    <button
                      type="button"
                      onClick={() => launchContractWorkflow('wf_purchase_contract', activeContract)}
                      className="oa-btn-ghost text-xs"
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
                      className="oa-btn-ghost text-xs"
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
                      className="oa-btn-brand text-xs"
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
            execRecords.filter((r) => r.kind === 'outbound'),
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

          const tabBadgeCount = (id: ContractSubTab): number | undefined => {
            if (id === 'inbound' && inboundList.length > 0) return inboundList.length;
            if (id === 'outbound' && outboundList.length > 0) return outboundList.length;
            if (id === 'invoice' && invoiceList.length > 0) return invoiceList.length;
            if (id === 'return' && returnList.length > 0) return returnList.length;
            return undefined;
          };

          return (
            <div className="space-y-4 text-xs">
              {/* 顶部单层清爽履约总览卡（概览指标 + 7 节点进度轨 + 履约清单，零套盒） */}
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:pr-5">
                    <RingGauge
                      value={gaugeValue}
                      size={64}
                      strokeWidth={6}
                      color={gaugeValue >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel={gaugeLabel}
                    />
                    <div>
                      <div className="text-[11px] font-medium text-slate-400">合同含税总额</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                        ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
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

                  <div className="grid flex-1 grid-cols-2 gap-x-5 gap-y-3 border-t border-[#EDF2F7] pt-3.5 sm:grid-cols-4 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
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

                {/* 7 节点履约进度轨（浅蓝铂底色，无外层重复边框） */}
                <DrawerStepRail
                  steps={CONTRACT_STAGE_NODES.map((n) => ({
                    key: n.key,
                    label: n.label,
                    subLabel: `${n.pct}%`,
                  }))}
                  currentIndex={Math.max(0, activeNodeIdx)}
                  completedAll={activeContract.contractStageNode === '已完成'}
                  className="!rounded-none !border-0 !border-t !border-[#EDF2F7] !bg-[#F8FAFD]/85 !shadow-none"
                />

                {/* 已做 / 未做节点清单与一键催办（平铺细分割分组） */}
                {activeChecklist.length > 0 && (
                  <div className="border-t border-[#EDF2F7] bg-[#FAFBFD] px-5 py-3">
                    <div
                      className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3"
                      style={{
                        gridTemplateColumns:
                          activeChecklist.length >= 4
                            ? undefined
                            : `repeat(${activeChecklist.length}, minmax(0, 1fr))`,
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
                              <span className="shrink-0 text-[10.5px] font-medium text-[#0F8A5F]">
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
                                className="shrink-0 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#2356D8] transition hover:bg-[#DCE7FE]"
                              >
                                催办
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 动态裁剪后的履约详情页签 */}
              <DrawerSection noPadding>
                <div className="flex flex-wrap items-center gap-1 border-b border-[#EDF2F7] bg-[#F8FAFD] px-4 py-2">
                  {visibleTabs.map((t) => {
                    const cnt = tabBadgeCount(t.id);
                    const active = detailTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setDetailTab(t.id)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? 'bg-[#2356D8] text-white shadow-sm'
                            : 'text-slate-600 hover:bg-white hover:text-[#1D46B8]'
                        }`}
                      >
                        <span>{t.label}</span>
                        {cnt !== undefined && (
                          <span
                            className={`rounded-full px-1.5 py-px text-[10px] tabular-nums ${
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
                                label: '合同编号',
                                value: (
                                  <CodeChip
                                    value={activeContract.code}
                                    onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                                  />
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
                              { label: '客户名称', value: activeContract.customer },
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
                                label: '主品牌',
                                value: activeContract.brand ? (
                                  <VendorLogo
                                    brand={activeContract.brand}
                                    size="xs"
                                    variant="pill"
                                  />
                                ) : (
                                  '综合集成'
                                ),
                              },
                              {
                                label: '业务性质',
                                value: (
                                  <StatusBadge value={activeContract.businessType || '自产'} />
                                ),
                              },
                              {
                                label: '含税合同额',
                                value: (
                                  <span className="tabular-nums">
                                    ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                                  </span>
                                ),
                              },
                              {
                                label: '电子用印状态',
                                value: activeSeal
                                  ? `已用印 · ${activeSeal.verifyCode}`
                                  : '待电子用印',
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

                      {detailTab === 'price' &&
                        (API_MODE === 'remote' ? (
                          remoteFulfillment?.priceApprovals?.length ? remoteFulfillment.priceApprovals.map(item => (
                            <div key={item.code} className="flex items-center justify-between py-2">
                              <span>{item.code} · ¥{item.amount.toLocaleString('zh-CN')}</span>
                              <StatusBadge value={({approved: '已通过', rejected: '已驳回', cancelled: '已撤销'} as Record<string,string>)[item.status] || '审批中'} />
                            </div>
                          )) : <div className="py-6 text-center text-slate-500">暂无价格审批记录</div>
                        ) : canUnmaskAmount ? (
                          <PriceApprovalDecisionPanel
                            docNo={`JGSP-${activeContract.code.slice(-6)}`}
                            customerName={activeContract.customer}
                            projectName={activeContract.title}
                            salesAmount={activeContract.amount || 1000000}
                            purchaseAmount={activeContract.purchaseAmount}
                            marginRate={activeContract.marginRate ?? 26.5}
                            compact
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                              <Lock className="h-4 w-4" />
                            </span>
                            <div className="font-semibold text-slate-700">采购底价与毛利已脱敏</div>
                            <div className="text-[11.5px] text-slate-400 tabular-nums">
                              当前合同含税销售额 ¥{(activeContract.amount || 0).toLocaleString('zh-CN')} · 价格审批已通过
                            </div>
                          </div>
                        ))}

                      {detailTab === 'payment' && (
                        <div className="space-y-4">
                          {/* 单层汇总指标条 */}
                          <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] border-b border-[#EDF2F7] pb-3.5">
                            <div className="pr-3">
                              <div className="text-[11px] text-slate-400">合同含税总额</div>
                              <div className="mt-1 text-base font-bold tabular-nums text-slate-900">
                                ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                              </div>
                            </div>
                            <div className="px-3">
                              <div className="text-[11px] text-slate-400">已核销回款</div>
                              <div className="mt-1 text-base font-bold tabular-nums text-[#0F8A5F]">
                                ¥{activeReceived.toLocaleString('zh-CN')}
                              </div>
                            </div>
                            <div className="pl-3">
                              <div className="text-[11px] text-slate-400">待收尾款</div>
                              <div
                                className={`mt-1 text-base font-bold tabular-nums ${
                                  activeRemaining > 0 ? 'text-[#DC2626]' : 'text-slate-400'
                                }`}
                              >
                                ¥{activeRemaining.toLocaleString('zh-CN')}
                              </div>
                            </div>
                          </div>

                          {/* 登记核销表单 */}
                          {activeRemaining > 0 ? (
                            <div className="space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                  <Banknote className="h-4 w-4 text-[#0F8A5F]" />
                                  登记收款核销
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
                                    className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8] hover:bg-[#DCE7FE]"
                                  >
                                    30% 节点款
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPayAmount(String(activeRemaining))}
                                    className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F] hover:bg-emerald-100"
                                  >
                                    全额结清
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                                <input
                                  type="number"
                                  min={0}
                                  value={payAmount}
                                  onChange={(e) => setPayAmount(e.target.value)}
                                  placeholder={`最高可核销 ¥${activeRemaining.toLocaleString('zh-CN')}`}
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
                                  placeholder="核销备注"
                                  className="oa-input h-8 py-1 sm:col-span-3"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    !approved || submittingPay ||
                                    !payAmount.trim() ||
                                    Boolean(payValidation && !payValidation.ok)
                                  }
                                  onClick={handleSubmitReceipt}
                                  className="oa-btn-brand h-8 justify-center sm:col-span-2"
                                >
                                  {submittingPay ? '提交中...' : '确认核销'}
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
                                      className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 hover:bg-rose-100/50"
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

                          {/* 关联银行回款流水 */}
                          {contractCashFlows.length > 0 && (
                            <div className="border-t border-[#EDF2F7] pt-3">
                              <div className="mb-2 text-[11.5px] font-semibold text-slate-600">
                                关联对公收款流水
                              </div>
                              <div className="divide-y divide-[#EDF2F7]">
                                {contractCashFlows.map((flow) => (
                                  <div
                                    key={flow.id}
                                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                                  >
                                    <div>
                                      <span className="font-medium text-slate-800">
                                        {[flow.flowNo, flow.summary].filter(Boolean).join(' · ')}
                                      </span>
                                      <span className="ml-2 text-[11px] text-slate-400 tabular-nums">
                                        {formatContractDate(flow.tradeDate, 'iso', '-')} · {flow.verifier}
                                      </span>
                                    </div>
                                    <span className="font-semibold tabular-nums text-[#0F8A5F]">
                                      +¥{flow.credit.toLocaleString('zh-CN')}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {detailTab === 'purchase' &&
                        (orders.length ? orders.map(linkedPurchase => (
                          <div key={linkedPurchase.id} className="space-y-3 pb-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
                              <div>
                                <div className="flex items-center gap-2 font-semibold text-slate-900">
                                  <span>{linkedPurchase.title}</span>
                                  {linkedPurchase.brand && (
                                    <VendorLogo brand={linkedPurchase.brand} size="xs" variant="pill" />
                                  )}
                                </div>
                                <div className="mt-1 font-mono text-[11px] text-slate-400">
                                  {linkedPurchase.code} · {linkedPurchase.customer}
                                </div>
                              </div>
                              <StatusBadge value={linkedPurchase.status} />
                            </div>
                            <div className="grid grid-cols-1 gap-4 rounded-lg bg-[#F8FAFD] px-4 py-3.5 sm:grid-cols-3">
                              {[
                                {
                                  label: '采购含税额',
                                  value: canUnmaskAmount && linkedPurchase.amount != null ? (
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
                                    <AvatarChip name={linkedPurchase.owner} showName size="sm" />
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
                        )) : (
                          <div className="flex flex-col items-center justify-center gap-2.5 py-7 text-center text-slate-500">
                            <div>尚未关联上游采购订单</div>
                            {canUnmaskAmount && approved && !(activeContract.contractStageNode === '已完成' || activeContract.status === '已完成') && (
                              <button
                                type="button"
                                onClick={() =>
                                  launchContractWorkflow('wf_purchase_contract', activeContract)
                                }
                                className="oa-btn-subtle text-xs"
                              >
                                <ShoppingCart className="h-3.5 w-3.5" />
                                下发采购订单
                              </button>
                            )}
                          </div>
                        ))}

                      {detailTab === 'inbound' && (
                        <div className="space-y-3.5">
                          {orderPicker}
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-800">采购入库登记</span>
                            <StatusBadge
                              value={activeChecklist.find(item => item.key === 'inbound')?.done ? '已完成' : '进行中'}
                            />
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <div className="relative sm:col-span-3">
                              <select
                                value={inboundWarehouse}
                                onChange={(e) => setInboundWarehouse(e.target.value)}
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
                              value={execSnInput}
                              onChange={(e) => setExecSnInput(e.target.value)}
                              placeholder="设备 SN 码，多个以逗号分隔"
                              className="oa-input h-8 py-1 font-mono sm:col-span-4"
                            />
                            <input
                              value={execRemarkInput}
                              onChange={(e) => setExecRemarkInput(e.target.value)}
                              placeholder="验货备注"
                              className="oa-input h-8 py-1 sm:col-span-3"
                            />
                            <button
                              type="button"
                              disabled={!approved || submittingExec || !execSnInput.trim() || (API_MODE === 'remote' && !selectedOrder)}
                              onClick={handleSubmitInbound}
                              className="oa-btn-brand h-8 justify-center sm:col-span-2"
                            >
                              <PackageCheck className="h-3.5 w-3.5" />
                              登记入库
                            </button>
                          </div>

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {inboundList.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无入库登记记录</div>
                            ) : (
                              inboundList.map((r) => (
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
                          {orderPicker}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                              <Truck className="h-4 w-4 text-[#2356D8]" />
                              出库登记（SN 码与维保年限）
                            </span>
                            <span className="text-[11px] tabular-nums text-[#0F8A5F]">
                              维保期至 {warrantyPreviewEnd}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <input
                              value={execSnInput}
                              onChange={(e) => setExecSnInput(e.target.value)}
                              placeholder="设备 SN 码（如 HW-2026-001, HW-2026-002）"
                              className="oa-input h-8 py-1 font-mono sm:col-span-5"
                            />
                            <div className="relative sm:col-span-2">
                              <select
                                value={outboundWarrantyYears}
                                onChange={(e) => setOutboundWarrantyYears(Number(e.target.value))}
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
                              value={outboundLogisticsNo}
                              onChange={(e) => setOutboundLogisticsNo(e.target.value)}
                              placeholder="物流单号"
                              className="oa-input h-8 py-1 font-mono sm:col-span-3"
                            />
                            <button
                              type="button"
                              disabled={!approved || submittingExec || !execSnInput.trim() || (API_MODE === 'remote' && !selectedOrder)}
                              onClick={handleSubmitOutbound}
                              className="oa-btn-brand h-8 justify-center sm:col-span-2"
                            >
                              <PackageCheck className="h-3.5 w-3.5" />
                              登记出库
                            </button>
                          </div>

                          <input
                            value={execRemarkInput}
                            onChange={(e) => setExecRemarkInput(e.target.value)}
                            placeholder="收货联系人或现场签收备注（选填）"
                            className="oa-input h-8 py-1 text-xs"
                          />

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {outboundList.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无出库登记记录</div>
                            ) : (
                              outboundList.map((r) => (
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

                      {detailTab === 'invoice' && (
                        <div className="space-y-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
                            <span className="font-semibold text-slate-800">销项开票登记</span>
                            <div className="flex items-center gap-3 tabular-nums">
                              <span className="text-slate-500">
                                已开票{' '}
                                <strong className="text-[#2356D8]">
                                  ¥{activeInvoiced.toLocaleString('zh-CN')}
                                </strong>
                              </span>
                              <span className="text-slate-300">|</span>
                              <span className="text-slate-500">
                                待开票{' '}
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
                                  className={`oa-input h-8 py-1 tabular-nums sm:col-span-4 ${
                                    invoiceValidation && !invoiceValidation.ok
                                      ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                      : ''
                                  }`}
                                />
                                <div className="relative sm:col-span-3">
                                  <select
                                    value={invoiceType}
                                    onChange={(e) => setInvoiceType(e.target.value)}
                                    className="oa-input h-8 appearance-none py-1 pr-8 text-xs"
                                  >
                                    {INVOICE_TYPE_OPTIONS.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                                </div>
                                <input
                                  value={invoiceNo}
                                  onChange={(e) => setInvoiceNo(e.target.value)}
                                  placeholder="发票号码"
                                  className="oa-input h-8 py-1 sm:col-span-3"
                                />
                                <button
                                  type="button"
                                  disabled={
                                    !approved || saving || !invoiceAmountInput.trim() ||
                                    Boolean(invoiceValidation && !invoiceValidation.ok)
                                  }
                                  onClick={handleSubmitInvoice}
                                  className="oa-btn-brand h-8 justify-center sm:col-span-2"
                                >
                                  登记开票
                                </button>
                                <input
                                  value={invoiceRemarkInput}
                                  onChange={(e) => setInvoiceRemarkInput(e.target.value)}
                                  placeholder="开票备注"
                                  className="oa-input h-8 py-1 sm:col-span-12"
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
                                      className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-[#BE123C] ring-1 ring-rose-200 hover:bg-rose-100/50"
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

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {invoiceList.length === 0 ? (
                              <div className="py-5 text-center text-slate-400">暂无开票明细记录</div>
                            ) : (
                              invoiceList.map((r) => (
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
                                  <span className="font-semibold tabular-nums text-[#0F8A5F]">
                                    ¥{(r.amount || 0).toLocaleString('zh-CN')} · {formatContractDate(r.date, 'iso', '-')}
                                  </span>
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
                              value={returnAmountInput}
                              onChange={(e) => setReturnAmountInput(e.target.value)}
                              placeholder="退还 / 红冲金额"
                              className={`oa-input h-8 py-1 tabular-nums sm:col-span-4 ${
                                returnExceedsTotal
                                  ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-[#DC2626]/15'
                                  : ''
                              }`}
                            />
                            <input
                              value={returnRemarkInput}
                              onChange={(e) => setReturnRemarkInput(e.target.value)}
                              placeholder="退换货原因与红字说明"
                              className="oa-input h-8 py-1 sm:col-span-5"
                            />
                            <button
                              type="button"
                              disabled={!approved || saving || returnExceedsTotal || Number(returnAmountInput) <= 0}
                              onClick={async () => {
                                const amt = Number(returnAmountInput);
                                if (!amt || amt <= 0 || returnExceedsTotal) return;
                                if (API_MODE === 'remote') {
                                  setSaving(true);
                                  try {
                                    await registerReturn('salesContracts', activeContract.id, amt, returnRemarkInput.trim());
                                    pushToast('已登记退还', 'success');
                                    setReloadSeq(n => n + 1);
                                  } catch {
                                    pushToast('退还未登记，请核对可退金额和权限', 'error');
                                    return;
                                  } finally {
                                    setSaving(false);
                                  }
                                } else addContractExecRecord('salesContracts', activeContract.id, {
                                  kind: 'return',
                                  code: `RT-${Date.now().toString().slice(-6)}`,
                                  date: getTodayStr(),
                                  amount: amt,
                                  remark: returnRemarkInput.trim() || '销售退货红冲登记',
                                });
                                setReturnAmountInput('');
                                setReturnRemarkInput('');
                              }}
                              className="oa-btn-ghost h-8 justify-center border-rose-200 text-[#BE123C] hover:bg-rose-50/50 sm:col-span-3"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              登记销售退还
                            </button>
                          </div>

                          {returnExceedsTotal && (
                            <div className="flex items-center gap-1.5 rounded-lg bg-rose-50 px-3 py-2 text-[11.5px] font-medium text-[#BE123C] ring-1 ring-rose-200">
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                              退还金额不能超过合同总额 ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                            </div>
                          )}

                          <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                            {returnList.length === 0 ? (
                              <div className="py-6 text-center text-slate-400">暂无销售退还记录</div>
                            ) : (
                              returnList.map((r) => (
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
                                    ¥{(r.amount || 0).toLocaleString('zh-CN')} · {formatContractDate(r.date, 'iso', '-')}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      )}

                      {detailTab === 'files' && (() => {
                        if (API_MODE === 'remote') return (
                          <button className="oa-btn-ghost" onClick={() => setPreviewContractId(activeContract.id)}>
                            {activeSeal ? '查看签章合同' : '预览制式合同'}
                          </button>
                        );
                        const lockedAddr = !['待审批', '待采购'].includes(
                          activeContract.contractStageNode || '待采购'
                        );
                        return (
                          <div className="space-y-4">
                            <div className="border-b border-[#EDF2F7] pb-4">
                              <div className="mb-2 flex items-center justify-between">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                                  <MapPin className="h-3.5 w-3.5 text-[#2356D8]" />
                                  收货地址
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
                              <div className="mb-2.5 text-[11.5px] text-slate-600">
                                {activeContract.deliveryAddress ||
                                  '深圳市南山区高新科技园核心数据中心机房'}
                              </div>
                              <div className="flex gap-2">
                                <input
                                  value={addressDraft}
                                  onChange={(e) => setAddressDraft(e.target.value)}
                                  disabled={lockedAddr}
                                  placeholder={
                                    lockedAddr ? '进入采购后不可修改收货地址' : '输入新收货地址'
                                  }
                                  className="oa-input h-8 flex-1 py-1 disabled:cursor-not-allowed disabled:bg-slate-100"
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
                                    setAddressDraft('');
                                  }}
                                  className="oa-btn-brand h-8 px-3"
                                >
                                  保存地址
                                </button>
                              </div>
                            </div>

                            <div className="divide-y divide-[#EDF2F7]">
                              {[
                                {
                                  name: `${activeContract.code}_制式电子合同.pdf`,
                                  tag: activeSeal ? `已用印 · ${activeSeal.verifyCode}` : '待电子用印',
                                  size: '1.8 MB',
                                },
                                {
                                  name: `${activeContract.code}_设备清单与收货确认函.docx`,
                                  tag: '配置与地址备案',
                                  size: '420 KB',
                                },
                              ].map((f) => (
                                <div
                                  key={f.name}
                                  className="flex items-center justify-between gap-3 py-2.5"
                                >
                                  <div className="min-w-0">
                                    <div className="truncate font-semibold text-slate-800">
                                      {f.name}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {f.tag} · {f.size}
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => setPreviewContractId(activeContract.id)}
                                      className="rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FE]"
                                    >
                                      预览
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!canDownload) {
                                          pushToast('当前账号暂不支持下载，可在线预览', 'warning');
                                          return;
                                        }
                                        pushToast(`已开始下载 ${f.name}`, 'success');
                                      }}
                                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                                        canDownload
                                          ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                          : 'cursor-not-allowed bg-slate-100 text-slate-400'
                                      }`}
                                    >
                                      {canDownload ? '下载' : '禁下载'}
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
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
        onSubmitted={() => { setApproval(null); setReloadSeq(n => n + 1); }} />}
    </PageShell>
  );
};
