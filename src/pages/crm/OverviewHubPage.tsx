import { PriceVoucherInput } from '@/components/crm/PriceVoucher';
import { QuoteTerms, initialQuoteTerms } from '@/components/crm/QuoteTerms';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Wallet,
  XCircle,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { Drawer, DrawerKvGrid, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { PriceApprovalDecisionPanel } from '@/components/workflow/PriceApprovalDecisionPanel';
import {
  DEFAULT_MARGIN_REDLINE,
  calculatePriceFinancials,
  createPriceApproval,
  getPriceApprovalDetail,
  listPriceApprovals,
  resolvePriceRowMetrics,
  submitPriceApprovalAction,
  type PriceApprovalRecordMeta,
} from '@/services/api/pricing.api';
import {
  OPERATION_API_ENDPOINTS,
  listCustomerOperations,
  updateCustomerOperationStage,
  type CustomerOpStage,
} from '@/services/api/operation.api';
import {
  queryProjectsBoard,
} from '@/services/api/salesProject.api';
import { Select } from 'antd';
import { listScopedCustomers } from '@/services/api/customer.api';
import { API_MODE, request } from '@/services/http';
import { CategoryBar, RingGauge } from '@/components/ui/DataVizKit';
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
  SegmentedTabs,
  TableSkeletonRows,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import { SavedViewBar } from '@/components/ui/SavedViewBar';
import {
  AmountCell,
  CodeChip,
  DensityToggle,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  rowPadY,
  type SortState,
  type TableDensity,
} from '@/components/ui/TableKit';
import { DELIVERY_CHECK_LABELS, RENEWAL_CHECK_LABELS } from '@/mock/hubSeedData';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { EquipmentLineItem, HubRow, OverviewHubType, ProjectRecord, PurchasePaymentLine } from '@/types/oa';

export type { OverviewHubType };

interface OverviewHubPageProps {
  hub: OverviewHubType;
}

const HUB_CONFIG: Record<
  OverviewHubType,
  {
    title: string;
    ctaLabel: string;
    templateCode: string;
    topTabs?: string[];
    stageTabs: string[];
    brandChips?: boolean;
  }
> = {
  priceApproval: {
    title: '价格审批总览',
    ctaLabel: '发起审批',
    templateCode: 'wf_price_approval',
    stageTabs: ['全部', '审批草稿', '审批中', '审批完成', '已驳回', '已作废'],
  },
  salesContracts: {
    title: '销售合同总览',
    ctaLabel: '新增合同',
    templateCode: 'wf_sales_contract',
    topTabs: ['总览', '账期合同', '7天临期/超期预警'],
    stageTabs: ['全部', '未启动', '进行中', '已完成', '已作废'],
  },
  purchaseContracts: {
    title: '采购合同总览',
    ctaLabel: '新增采购',
    templateCode: 'wf_purchase_contract',
    stageTabs: ['全部', '草稿', '进行中', '已取消', '已完成', '已作废'],
  },
  loanContracts: {
    title: '销售借测总览',
    ctaLabel: '新增借测',
    templateCode: 'wf_sales_loan',
    stageTabs: ['全部', '待执行', '设备准备', '收款核销', '到货确认', '项目测试', '设备退库', '完成', '作废'],
  },
  projectTest: {
    title: '项目测试总览',
    ctaLabel: '新增测试',
    templateCode: 'wf_test',
    stageTabs: ['全部', '启动', '执行', '复核', '完成'],
  },
  projectDelivery: {
    title: '项目交付总览',
    ctaLabel: '新增交付',
    templateCode: 'wf_delivery',
    topTabs: ['总览', '原厂服务', '我司服务', '第三方服务'],
    stageTabs: ['全部', '启动', '执行', '收尾', '复核', '评价', '完成', '作废'],
  },
  serviceManage: {
    title: '服务管理总览',
    ctaLabel: '新增工单',
    templateCode: 'wf_400',
    topTabs: ['400工单问题', '客户巡检'],
    stageTabs: ['全部', '启动', '执行', '复核', '评价', '完成', '作废'],
  },
  renewProject: {
    title: '续费项目总览',
    ctaLabel: '发起续费',
    templateCode: 'wf_renew',
    stageTabs: ['全部', '必签', '可控', '参与'],
  },
  customerOp: {
    title: '客户经营管理',
    ctaLabel: '发起经营',
    templateCode: 'wf_client_op',
    stageTabs: ['全部', '机会分析', '机会验证', '机会跟进', '机会成交', '机会关闭'],
  },
  productOp: {
    title: '产品经营管理',
    ctaLabel: '发起协同',
    templateCode: 'wf_task',
    stageTabs: ['全部', '已渗透', '待挖掘'],
    brandChips: true,
  },
};

const PRICE_BRAND_OPTIONS = [
  '深信服',
  '华为',
  'IP-guard',
  '腾讯云',
  '阿里云',
  '长亭',
  '天融信',
  '安恒',
  '华三',
  '思科',
  '文亭',
];

function buildInitialPriceItems(project?: ProjectRecord | null): EquipmentLineItem[] {
  const remote = API_MODE === 'remote';
  if (project?.items && project.items.length > 0) {
    return project.items.map((it, idx) => {
      const unit = Math.max(0, Number(it.unitPrice) || 0);
      const list = remote ? it.listPrice ?? 0 : Math.max(unit, Number(it.listPrice) || Math.round(unit / 0.85));
      const cost =
        remote ? it.costPrice ?? undefined : it.costPrice ?? Math.round(unit * 0.72);
      return {
        ...it,
        id: it.id || `pa-item-${Date.now()}-${idx}`,
        qty: Math.max(1, Math.round(Number(it.qty) || 1)),
        listPrice: list,
        unitPrice: unit,
        costPrice: cost,
        taxRate: Number.isFinite(Number(it.taxRate)) ? Number(it.taxRate) : 13,
      };
    });
  }
  if (project?.productLines && project.productLines.length > 0) {
    return project.productLines.map((pl, idx) => {
      const unit = Math.max(0, Math.round((Number(pl.amountWan) || 0) * 10000));
      return {
        id: `pa-item-${Date.now()}-${idx}`,
        brand: pl.brand || project.brand || '深信服',
        productName: pl.productLine || '网络安全产品',
        invoiceName: pl.productLine || '信息安全产品',
        model: pl.productLine || '标准配置',
        spec: pl.salesScene || '标准配置',
        unit: '套',
        qty: 1,
        listPrice: remote ? 0 : Math.round(unit / 0.85),
        unitPrice: unit,
        costPrice: remote ? undefined : Math.round(unit * 0.72),
        taxRate: 13,
        isStrategic: true,
        isGift: false,
      };
    });
  }
  const baseAmt = remote ? Number(project?.expectedAmount) || 0 : Math.max(10000, Math.round(Number(project?.expectedAmount) || 120000));
  const brand = project?.brand || '深信服';
  return [
    {
      id: `pa-item-${Date.now()}-0`,
      brand,
      productName: `${brand}安全方案`,
      invoiceName: '信息安全设备',
      model: '标准配置',
      spec: '标准配置',
      unit: '套',
      qty: 1,
      listPrice: remote ? 0 : Math.round(baseAmt / 0.85),
      unitPrice: baseAmt,
      costPrice: remote ? undefined : Math.round(baseAmt * 0.72),
      taxRate: 13,
      isStrategic: true,
      isGift: false,
    },
  ];
}

function CustomerOpportunityModal({ open, onClose, onCreated }: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [customers, setCustomers] = useState<{ value: string; label: string }[]>([]);
  const [customerId, setCustomerId] = useState<string>();
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [brand, setBrand] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setCustomers([]);
    setCustomerId(undefined);
    setTitle('');
    setAmount('');
    setBrand('');
    setError('');
    setLoading(true);
    void listScopedCustomers({}, { fallbackCustomers: [], signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return;
        if (result.source !== 'remote') throw new Error();
        setCustomers(result.data.items.map(c => ({ value: c.id, label: c.name })));
        if (!result.data.items.length) setError('暂无可选客户');
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('客户加载失败，请重新打开');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open]);

  const save = async () => {
    if (saving || !customerId || !title.trim()) return;
    if (amount && !/^\d{1,16}(?:\.\d{1,2})?$/.test(amount.trim())) {
      setError('请输入非负金额，最多两位小数');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data } = await request<{ id: string; customerId: string; title: string }>(
        OPERATION_API_ENDPOINTS.customerOperations,
        { method: 'POST', body: JSON.stringify({
          customerId, title: title.trim(), vendorBrand: brand.trim(), estimatedAmount: Number(amount),
        }) }
      );
      if (!data?.id || data.customerId !== customerId || data.title !== title.trim()) throw new Error();
      onCreated();
    } catch {
      setError('未能确认创建结果，请刷新列表后再试');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="发起经营" onClose={() => !saving && onClose()} footer={
      <>
        <button type="button" className="oa-btn-ghost text-xs" disabled={saving} onClick={onClose}>取消</button>
        <button type="button" className="oa-btn-brand text-xs" disabled={saving || loading || !customerId || !title.trim()} onClick={() => void save()}>
          {saving ? '提交中…' : '创建机会'}
        </button>
      </>
    }>
      <div className="space-y-4 text-xs">
        <label className="block space-y-1.5">
          <span>客户</span>
          <Select className="w-full" showSearch optionFilterProp="label" placeholder="选择客户" loading={loading}
            disabled={saving || loading} value={customerId} options={customers} onChange={setCustomerId} />
        </label>
        <label className="block space-y-1.5">
          <span>机会名称</span>
          <input className="oa-input" disabled={saving} value={title} onChange={e => setTitle(e.target.value)} placeholder="请输入机会名称" />
        </label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span>原厂</span>
            <input className="oa-input" disabled={saving} value={brand} onChange={e => setBrand(e.target.value)} placeholder="选填" />
          </label>
          <label className="space-y-1.5">
            <span>预计金额（元）</span>
            <input className="oa-input" inputMode="decimal" disabled={saving} value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" />
          </label>
        </div>
        {error && <div role="alert" className="text-rose-600">{error}</div>}
      </div>
    </Modal>
  );
}

export const OverviewHubPage: React.FC<OverviewHubPageProps> = ({ hub }) => {
  const navigate = useNavigate();
  const {
    user,
    hasPermission,
    projects,
    getVisibleHubRows,
    openStartWorkflow,
    updateHubRow,
    advanceHubStage,
    toggleDeliveryCheck,
    toggleRenewalCheck,
    confirmRenewalWin,
    recordContractPayment,
    syncContractToErp,
    convertOpToLead,
    pushToast,
  } = useOAStore();

  const cfg = HUB_CONFIG[hub];
  const storeRows = getVisibleHubRows(hub);

  const [remotePriceRows, setRemotePriceRows] = useState<HubRow[] | null>(null);
  const [priceListLoading, setPriceListLoading] = useState(false);
  const [priceDetailsById, setPriceDetailsById] = useState<Record<string, PriceApprovalRecordMeta>>({});
  const [activePriceMeta, setActivePriceMeta] = useState<PriceApprovalRecordMeta | null>(null);
  const [priceActionLoading, setPriceActionLoading] = useState<'approve' | 'reject' | null>(null);
  const [priceRefreshNonce, setPriceRefreshNonce] = useState(0);

  // 价格审批直连新建弹窗（真实调用 POST /api/v1/sales/price-approvals）
  const [priceProjectOptions, setPriceProjectOptions] = useState<ProjectRecord[]>([]);
  const [priceCreateOpen, setPriceCreateOpen] = useState(false);
  const [priceProjectId, setPriceProjectId] = useState('');
  const [priceItems, setPriceItems] = useState<EquipmentLineItem[]>(() => buildInitialPriceItems(null));
  const [payments, setPayments] = useState<(PurchasePaymentLine & { scan?: File })[]>([]);
  const [priceExpenseInput, setPriceExpenseInput] = useState('0');
  const [terms, setTerms] = useState(() => initialQuoteTerms());
  const [priceApplyReason, setPriceApplyReason] = useState('');
  const [priceCreateSubmitting, setPriceCreateSubmitting] = useState(false);
  const [priceCreateError, setPriceCreateError] = useState<string | null>(null);

  const remoteOp = hub === 'customerOp' && API_MODE === 'remote';
  const [opRows, setRemoteCustomerOpRows] = useState<HubRow[]>([]);
  const remoteCustomerOpRows = remoteOp ? opRows : null;
  const [opLoading, setOpLoading] = useState(false);
  const [opError, setOpError] = useState(false);
  const [opCreateOpen, setOpCreateOpen] = useState(false);
  const [convertedOps, setConvertedOps] = useState<string[]>([]);
  const [customerOpAmountMasked, setCustomerOpAmountMasked] = useState(false);
  const [customerOpRefreshNonce, setCustomerOpRefreshNonce] = useState(0);
  const [customerOpActionLoading, setCustomerOpActionLoading] = useState<'stage' | 'note' | null>(null);
  const [customerOpConvertingId, setCustomerOpConvertingId] = useState<string | null>(null);

  const rows =
    hub === 'priceApproval' && (API_MODE === 'remote' || remotePriceRows)
      ? remotePriceRows ?? []
      : hub === 'customerOp' && remoteCustomerOpRows !== null
      ? remoteCustomerOpRows
      : storeRows;

  const [topTab, setTopTab] = useState(cfg.topTabs?.[0] || '');
  const [stageTab, setStageTab] = useState('全部');
  const [brandChip, setBrandChip] = useState('全部');
  const [keyword, setKeyword] = useState('');
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [remarkDraft, setRemarkDraft] = useState('');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payRemarkInput, setPayRemarkInput] = useState('');
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');
  const [mobileStatsOpen, setMobileStatsOpen] = useState(false);

  useEffect(() => {
    setTopTab(cfg.topTabs?.[0] || '');
    setStageTab('全部');
    setBrandChip('全部');
    setKeyword('');
    setSortState(null);
    setActiveRowId(null);
    setActivePriceMeta(null);
    setPayAmountInput('');
    setPayRemarkInput('');
  }, [hub, cfg]);

  useEffect(() => {
    setPriceCreateOpen(false);
    setPayments([]);
    setPriceItems([]);
  }, [hub, user?.id]);

  // 价格审批总览挂载与刷新时真实请求 GET /api/v1/sales/price-approvals
  useEffect(() => {
    if (hub !== 'priceApproval') {
      setRemotePriceRows(null);
      setPriceListLoading(false);
      setPriceDetailsById({});
      return;
    }
    const controller = new AbortController();
    setActivePriceMeta(null);
    setActiveRowId(null);
    setRemotePriceRows(null);
    setPriceListLoading(API_MODE === 'remote');
    setPriceDetailsById({});
    void listPriceApprovals({}, storeRows, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'fallback') pushToast('报价列表加载失败，请刷新重试', 'warning');
        setPriceDetailsById(res.data.detailsById || {});
        if (res.data.remoteHasRows) {
          setRemotePriceRows(res.data.items);
        } else {
          setRemotePriceRows(null);
        }
      })
      .catch(() => {
        // ignore abort or silently preserve store fallback
      })
      .finally(() => {
        if (!controller.signal.aborted) setPriceListLoading(false);
      });
    return () => controller.abort();
  }, [hub, priceRefreshNonce, user?.id]);

  // 价格审批总览加载可关联的在跟销售项目（用于发起真实价格审批）
  useEffect(() => {
    if (hub !== 'priceApproval') {
      setPriceProjectOptions([]);
      return;
    }
    const controller = new AbortController();
    void queryProjectsBoard({}, { projects }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'fallback') {
          setPriceProjectOptions([]);
          return;
        }
        const rawList = res.data.allProjects ?? res.data.filtered ?? [];
        const active = rawList.filter(
          (p) => p.stage !== '合同签约' && p.stage !== '丢单/取消' && p.stageSwitchOpen !== false
        );
        setPriceProjectOptions(active);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPriceProjectOptions([]);
      });
    return () => controller.abort();
  }, [hub, projects, priceRefreshNonce]);

  const selectedPriceProject = useMemo(
    () => priceProjectOptions.find((p) => p.id === priceProjectId) || null,
    [priceProjectOptions, priceProjectId]
  );

  const missingCost = priceItems.some(it => !Number.isFinite(it.costPrice));
  const priceCreatePreview = useMemo(
    () =>
      calculatePriceFinancials(
        priceItems,
        payments,
        Math.max(0, Number(priceExpenseInput) || 0),
        DEFAULT_MARGIN_REDLINE,
        { taxMode: 'incl' }
      ),
    [priceItems, payments, priceExpenseInput]
  );

  const openPriceCreateModal = (presetProjectId?: string) => {
    const picked =
      (presetProjectId && priceProjectOptions.find((p) => p.id === presetProjectId)) ||
      priceProjectOptions[0] ||
      null;
    setPayments([]);
    setTerms(initialQuoteTerms(picked));
    setPriceProjectId(picked?.id || '');
    setPriceItems(buildInitialPriceItems(picked));
    setPriceExpenseInput('0');
    setPriceApplyReason('');
    setPriceCreateError(null);
    setPriceCreateOpen(true);
  };

  const handleSelectPriceProject = (nextId: string) => {
    setPriceProjectId(nextId);
    setPriceCreateError(null);
    const picked = priceProjectOptions.find((p) => p.id === nextId) || null;
    if (picked) {
      setPayments([]);
      setTerms(initialQuoteTerms(picked));
      setPriceApplyReason('');
      setPriceExpenseInput('0');
      setPriceItems(buildInitialPriceItems(picked));
    }
  };

  const handleUpdatePriceItem = (id: string, patch: Partial<EquipmentLineItem>) => {
    setPriceItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    setPriceCreateError(null);
  };

  const handleAddPriceItem = () => {
    const brand = selectedPriceProject?.brand || priceItems[0]?.brand || '深信服';
    setPriceItems((prev) => [
      ...prev,
      {
        id: `pa-item-${Date.now()}-${prev.length}`,
        brand,
        productName: '',
        invoiceName: '信息安全设备',
        model: '',
        spec: '标准配置',
        unit: '台',
        qty: 1,
        listPrice: API_MODE === 'remote' ? 0 : 50000,
        unitPrice: API_MODE === 'remote' ? 0 : 42000,
        costPrice: API_MODE === 'remote' ? undefined : 30000,
        taxRate: 13,
        isStrategic: false,
        isGift: false,
      },
    ]);
  };

  const updatePayment = (id: string, patch: Partial<PurchasePaymentLine> & { scan?: File }) => {
    setPayments(rows => rows.map(row => row.id === id ? { ...row, ...patch } : row));
    setPriceCreateError(null);
  };

  const handleSubmitPriceApproval = async () => {
    if (!selectedPriceProject) {
      setPriceCreateError('请先选择关联销售项目');
      return;
    }
    if (priceItems.length === 0) {
      setPriceCreateError('请至少保留一条产品报价明细');
      return;
    }
    if (missingCost) {
      setPriceCreateError('请填写各项采购单价');
      return;
    }
    const invalidRow = priceItems.find(
      (it) =>
        !(Number(it.qty) > 0) ||
        Number(it.costPrice) < 0 ||
        (!it.isGift && Number(it.unitPrice) < 0)
    );
    if (invalidRow) {
      setPriceCreateError('请检查产品数量与单价，数量须大于 0 且单价不可为负');
      return;
    }
    if (payments.some(row => !row.supplierName.trim() || !Number.isFinite(row.purchaseAmount) ||
      row.purchaseAmount < 0 || !Number.isFinite(row.purchaseDiscountRate) ||
      row.purchaseDiscountRate < 0 || row.purchaseDiscountRate > 100 || Number(row.purchaseDiscountRate.toFixed(2)) !== row.purchaseDiscountRate)) {
      setPriceCreateError('请核对供应商、采购金额和采购折扣');
      return;
    }
    if (payments.reduce((bytes, row) => bytes + (row.scan?.size ?? 0), 0) > 32 * 1024 * 1024) {
      setPriceCreateError('批文合计不能超过 32 MB');
      return;
    }
    const expenseVal = Number(priceExpenseInput);
    const invalidMoney = [expenseVal, ...payments.map(row => row.purchaseAmount),
      ...priceItems.flatMap(row => [row.costPrice!, row.listPrice ?? 0, row.unitPrice])].some(
        value => value < 0 || !Number.isFinite(value) || Number(value.toFixed(2)) !== value
      );
    if (invalidMoney) {
      setPriceCreateError('金额不能为负，最多保留两位小数');
      return;
    }
    setPriceCreateSubmitting(true);
    setPriceCreateError(null);
    try {
      const res = await createPriceApproval({
        ...terms,
        title: terms.title.trim() || `${selectedPriceProject.name}价格审批`,
        customerName: selectedPriceProject.customerName,
        owner: selectedPriceProject.salesOwner || user?.name || '当前销售',
        linkedProjectId: selectedPriceProject.id,
        estimatedExpenseAmount: expenseVal,
        companyMarginRedline: DEFAULT_MARGIN_REDLINE,
        applyReason: priceApplyReason.trim(),
        items: priceItems,
        purchaseLines: payments,
      });

      if (API_MODE === 'remote' && res.source !== 'remote') {
        const errMsg = res.fallbackReason || '提交价格审批失败，请检查报价明细与项目状态';
        setPriceCreateError(errMsg);
        pushToast(errMsg, 'warning');
        return;
      }

      const createdRow = res.data.row;
      if (res.data.meta) {
        setPriceDetailsById((prev) => ({ ...prev, [createdRow.id]: res.data.meta! }));
      }
      setRemotePriceRows((prev) => [
        createdRow,
        ...(prev || (API_MODE === 'remote' ? [] : storeRows)).filter((r) => r.id !== createdRow.id),
      ]);
      setPriceCreateOpen(false);
      setPayments([]);
      if (API_MODE === 'remote') {
        setPriceRefreshNonce((n) => n + 1);
      }
      pushToast(`已提交价格审批 ${createdRow.code}`, 'success');
    } finally {
      setPriceCreateSubmitting(false);
    }
  };

  useEffect(() => {
    if (remoteOp) setActiveRowId(null);
    setRemoteCustomerOpRows([]);
    setCustomerOpAmountMasked(false);
    setOpCreateOpen(false);
    setOpError(false);
    if (!remoteOp) return;
    const controller = new AbortController();
    setOpLoading(true);
    void listCustomerOperations({}, [], controller.signal)
      .then(res => {
        if (controller.signal.aborted) return;
        if (res.source !== 'remote') throw new Error();
        setRemoteCustomerOpRows(res.data.items.map(item => item.row));
        setCustomerOpAmountMasked(Boolean(res.data.amountMasked));
      })
      .catch(() => {
        if (!controller.signal.aborted) setOpError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setOpLoading(false);
      });
    return () => controller.abort();
  }, [remoteOp, customerOpRefreshNonce, user?.id]);

  const activeRow = useMemo(() => rows.find((r) => r.id === activeRowId) || null, [rows, activeRowId]);

  // 打开价格审批抽屉时拉取后端单条详情（含双口径高精度损益、明细行、采购付款与待办任务）
  useEffect(() => {
    if (hub !== 'priceApproval' || !activeRowId) {
      setActivePriceMeta(null);
      return;
    }
    const cached = priceDetailsById[activeRowId] || null;
    setActivePriceMeta(cached);
    if (API_MODE !== 'remote' || cached?.source !== 'remote') return;

    const controller = new AbortController();
    void getPriceApprovalDetail(activeRowId, activeRow || undefined, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source !== 'remote' || !res.data.meta || res.data.meta.id !== activeRowId) {
          setActivePriceMeta(null);
          setActiveRowId(null);
          pushToast('无法查看该报价，请刷新后重试', 'warning');
          return;
        }
        if (res.source === 'remote' && res.data.meta) {
          setActivePriceMeta(res.data.meta);
          setPriceDetailsById((prev) => ({ ...prev, [activeRowId]: res.data.meta }));
          if (res.data.row) {
            const refreshedRow = res.data.row;
            setRemotePriceRows((prev) =>
              prev ? prev.map((r) => (r.id === activeRowId ? refreshedRow : r)) : prev
            );
          }
        }
      })
      .catch(() => {
        // fallback cleanly to cached list metadata
      });
    return () => controller.abort();
  }, [hub, activeRowId]);

  const filtered = useMemo(() => {
    const list = rows.filter((row) => {
      if (cfg.topTabs && topTab && topTab !== '总览' && row.subGroup && row.subGroup !== topTab) {
        return false;
      }
      if (stageTab !== '全部' && row.status !== stageTab) return false;
      if (cfg.brandChips && brandChip !== '全部' && row.brand !== brandChip) return false;
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        return (
          row.title.toLowerCase().includes(kw) ||
          row.customer.toLowerCase().includes(kw) ||
          row.code.toLowerCase().includes(kw)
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
        return dir === 'asc' ? (Number(av) || 0) - (Number(bv) || 0) : (Number(bv) || 0) - (Number(av) || 0);
      }
      return dir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN')
        : String(bv ?? '').localeCompare(String(av ?? ''), 'zh-CN');
    });
  }, [cfg, rows, topTab, stageTab, brandChip, keyword, sortState]);

  const cellPy = rowPadY(density);

  const linearStages = useMemo(
    () =>
      cfg.stageTabs.filter(
        (s) => !['全部', '已驳回', '已作废', '作废', '已取消', '机会丢单', '机会关闭'].includes(s)
      ),
    [cfg.stageTabs]
  );

  const opBusy = !!customerOpActionLoading || !!customerOpConvertingId;
  const handleCustomerOpAdvance = async (row: HubRow) => {
    const idx = linearStages.indexOf(row.status);
    if (idx < 0 || idx >= linearStages.length - 1 || opBusy) return;
    if (!remoteOp) {
      advanceHubStage('customerOp', row.id, linearStages);
      return;
    }
    const stage = linearStages[idx + 1] as CustomerOpStage;
    setCustomerOpActionLoading('stage');
    try {
      const result = await updateCustomerOperationStage(row.id, { stage });
      if (result.source !== 'remote' || result.data.id !== row.id || result.data.stage !== stage) throw new Error();
      const latest = await listCustomerOperations({}, []);
      if (latest.source !== 'remote') throw new Error();
      const confirmed = latest.data.items.find(item => item.id === row.id);
      setRemoteCustomerOpRows(latest.data.items.map(item => item.row));
      setCustomerOpAmountMasked(Boolean(latest.data.amountMasked));
      if (confirmed?.stage !== stage) throw new Error();
      pushToast(`已推进至「${stage}」`, 'success');
    } catch {
      pushToast('阶段推进失败，请刷新后核对', 'error');
    } finally {
      setCustomerOpActionLoading(null);
    }
  };

  const saveOpNote = async (row: HubRow) => {
    if (opBusy) return;
    const link = row.extra?.match(/已转销售线索 LD-[\w-]+/)?.[0];
    const note = link && !remarkDraft.includes(link) ? [remarkDraft.trim(), link].filter(Boolean).join(' · ') : remarkDraft.trim();
    setCustomerOpActionLoading('note');
    try {
      const { data } = await request<{ id: string; stage: string }>(
        `${OPERATION_API_ENDPOINTS.customerOperations}/${encodeURIComponent(row.id)}`,
        { method: 'PATCH', body: JSON.stringify({ note }) }
      );
      if (data?.id !== row.id) throw new Error();
      if (data.stage !== row.status) {
        setCustomerOpRefreshNonce(n => n + 1);
      } else {
        setRemoteCustomerOpRows(prev => prev.map(item => item.id === row.id ? { ...item, extra: note } : item));
      }
      setRemarkDraft(note);
      pushToast('说明已保存', 'success');
    } catch {
      pushToast('说明保存失败，请重试', 'error');
    } finally {
      setCustomerOpActionLoading(null);
    }
  };

  const handleCustomerOpConvertLead = async (row: HubRow) => {
    if (opBusy || convertedOps.includes(row.id)) return;
    if (!remoteOp) {
      convertOpToLead(row.id);
      return;
    }
    setCustomerOpConvertingId(row.id);
    try {
      // 服务端凭经营单 ID 校验客户范围，避免按同名客户猜测归属。
      const { data } = await request<{ processedCount: number; createdIds: string[] }>(
        OPERATION_API_ENDPOINTS.brandActions,
        { method: 'POST', body: JSON.stringify({
          actionType: 'lead', idempotencyKey: 'customer-op:' + row.id,
          items: [{ id: row.id, sourceType: 'productOp' }],
        }) }
      );
      const leadId = data?.createdIds?.[0];
      if (!leadId || data.processedCount !== 1) throw new Error();
      const note = [remarkDraft.trim(), `已转销售线索 LD-${leadId}`].filter(Boolean).join(' · ');
      try {
        const stage = row.status === '机会验证' ? '机会跟进' : undefined;
        const saved = await request<{ id: string; stage: string }>(
          `${OPERATION_API_ENDPOINTS.customerOperations}/${encodeURIComponent(row.id)}`,
          { method: 'PATCH', body: JSON.stringify({ note, stage }) }
        );
        if (saved.data.id !== row.id || (stage && saved.data.stage !== stage)) throw new Error();
        setConvertedOps(prev => [...prev, row.id]);
        pushToast('已转入销售线索', 'success');
      } catch {
        pushToast('线索已创建，请重试更新经营单', 'warning');
      }
      setCustomerOpRefreshNonce(n => n + 1);
    } catch {
      pushToast('未能确认转入结果，请核对线索池', 'error');
    } finally {
      setCustomerOpConvertingId(null);
    }
  };

  const handlePriceDecision = async (action: 'approve' | 'reject') => {
    if (!activeRow || hub !== 'priceApproval') return;
    setPriceActionLoading(action);
    try {
      const meta = activePriceMeta?.id === activeRow.id ? activePriceMeta : priceDetailsById[activeRow.id];
      if (API_MODE === 'remote' && meta?.source !== 'remote') {
        pushToast('请刷新后再审批', 'warning');
        return;
      }
      if (meta?.source === 'remote') {
        const res = await submitPriceApprovalAction(activeRow.id, {
          action,
          comment: remarkDraft,
          pendingTaskId: meta.pendingTaskId,
          pendingTaskAction: meta.pendingTaskAction,
        });
        if (!res.data.ok) {
          pushToast(res.data.message || '审批提交失败', 'warning');
          return;
        }
        pushToast(
          action === 'approve'
            ? `${activeRow.code} 已提交审批意见`
            : `${activeRow.code} 已驳回修订`,
          action === 'approve' ? 'success' : 'info'
        );
        setPriceRefreshNonce((n) => n + 1);
        setActiveRowId(null);
      } else {
        if (action === 'approve') {
          advanceHubStage('priceApproval', activeRow.id, linearStages);
        } else {
          updateHubRow('priceApproval', activeRow.id, {
            status: '已驳回',
            extra: remarkDraft.trim() || '已驳回修订',
          });
        }
      }
    } finally {
      setPriceActionLoading(null);
    }
  };

  const launchTemplate = (row?: HubRow) => {
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === cfg.templateCode) || WORKFLOW_TEMPLATES[0];
    openStartWorkflow(
      tpl,
      row
        ? {
            title: row.title,
            customerName: row.customer,
            amount: row.amount,
            linkedProjectId: row.linkedProjectId,
            remark: row.extra || '',
          }
        : undefined
    );
  };

  const summaryStats = useMemo(() => {
    const totalAmount = filtered.reduce((acc, r) => acc + (r.amount || 0), 0);
    const totalReceived = filtered.reduce(
      (acc, r) => acc + (r.receivedAmount ?? Math.round(((r.amount || 0) * (r.progress || 0)) / 100)),
      0
    );
    const withProgress = filtered.filter((r) => r.progress !== undefined);
    const avgProgress = withProgress.length
      ? Math.round(withProgress.reduce((acc, r) => acc + (r.progress || 0), 0) / withProgress.length)
      : null;
    const completedCount = filtered.filter((r) =>
      ['已完成', '完成', '审批完成', '已渗透', '机会成交'].includes(r.status)
    ).length;
    return { totalAmount, totalReceived, avgProgress, completedCount };
  }, [filtered]);

  const progressMetric =
    hub === 'salesContracts' && summaryStats.totalAmount > 0
      ? Math.round((summaryStats.totalReceived / summaryStats.totalAmount) * 100)
      : summaryStats.avgProgress !== null
      ? summaryStats.avgProgress
      : filtered.length
      ? Math.round((summaryStats.completedCount / filtered.length) * 100)
      : 0;

  const activeReceived = activeRow
    ? activeRow.receivedAmount ?? Math.round(((activeRow.amount || 0) * (activeRow.progress || 0)) / 100)
    : 0;
  const activeRemaining = activeRow ? Math.max(0, (activeRow.amount || 0) - activeReceived) : 0;
  const deliveryChecks = activeRow?.deliveryChecks || [false, false, false, false];
  const deliveryCheckedCount = deliveryChecks.filter(Boolean).length;
  const renewalChecks = activeRow?.renewalChecks || [false, false];
  const renewalCheckedAll = renewalChecks.every(Boolean);

  const priceStructure = useMemo(() => {
    if (hub !== 'priceApproval') return null;
    const count = filtered.length;
    const denom = Math.max(1, count);
    const toPct1 = (n: number) => (count === 0 ? 0 : Math.round((n / denom) * 1000) / 10);

    const metricsList = filtered.map((r) => ({
      row: r,
      metrics: resolvePriceRowMetrics(r, priceDetailsById[r.id]),
    }));

    const specialCnt = metricsList.filter((m) => m.metrics.isSpecialPrice).length;
    const selfCnt = metricsList.filter((m) => m.row.businessType !== '过单').length;
    const passCnt = count - selfCnt;
    const ourSvcCnt = metricsList.filter((m) => m.metrics.serviceType === '我司服务').length;
    const vendorSvcCnt = metricsList.filter((m) => m.metrics.serviceType === '原厂服务').length;
    const otherSvcCnt = Math.max(0, count - ourSvcCnt - vendorSvcCnt);
    const lowMarginCnt = metricsList.filter((m) => m.metrics.isBelowRedline).length;

    const ourSvcPct = toPct1(ourSvcCnt);
    const vendorSvcPct = toPct1(vendorSvcCnt);
    const otherSvcPct =
      count === 0 ? 0 : Math.max(0, Math.round((100 - ourSvcPct - vendorSvcPct) * 10) / 10);
    const selfPct = toPct1(selfCnt);
    const passPct = count === 0 ? 0 : Math.max(0, Math.round((100 - selfPct) * 10) / 10);

    return {
      specialPct: Math.round((specialCnt / denom) * 100),
      selfPct,
      passPct,
      ourSvcPct,
      vendorSvcPct,
      otherSvcPct,
      ourSvcCnt,
      vendorSvcCnt,
      otherSvcCnt,
      specialCnt,
      selfCnt,
      passCnt,
      lowMarginCnt,
    };
  }, [filtered, hub, priceDetailsById]);

  return (
    <PageShell>
      {/* 指标概览带（手机端 2 列矩形，3 卡第 3 张跨双列） */}
      <MetricBand
        cols={3}
        className="[&>div>div]:!grid-cols-2 sm:[&>div>div]:!grid-cols-3 [&>div>div>*]:min-w-0"
      >
        <MetricTile
          label="当前筛选单据"
          value={filtered.length}
          unit="条"
          meta={filtered.length !== rows.length ? `全量 ${rows.length} 条` : undefined}
          icon={<FileText className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label={
            hub === 'salesContracts'
              ? '累计签约 / 已回款'
              : summaryStats.totalAmount > 0
              ? '涉及汇总金额'
              : '已达标单据'
          }
          value={
            hub === 'customerOp' && customerOpAmountMasked
              ? '—'
              : summaryStats.totalAmount > 0
              ? `¥${(summaryStats.totalAmount / 10000).toFixed(1)}`
              : summaryStats.completedCount
          }
          unit={
            hub === 'customerOp' && customerOpAmountMasked
              ? undefined
              : summaryStats.totalAmount > 0
              ? '万'
              : '项'
          }
          subLabel={
            hub === 'customerOp' && customerOpAmountMasked
              ? '金额已隐藏'
              : hub === 'salesContracts'
              ? `已收 ¥${(summaryStats.totalReceived / 10000).toFixed(1)}万`
              : undefined
          }
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label={hub === 'salesContracts' ? '综合回款核销率' : summaryStats.avgProgress !== null ? '平均推进进度' : '整体完成占比'}
          value={`${progressMetric}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={progressMetric}
          className="col-span-2 sm:col-span-1"
        />
      </MetricBand>

      {/* 价格审批专属：手机端按需折叠结构摘要条；平板/桌面端保持三图结构统计 */}
      {hub === 'priceApproval' && priceStructure && (
        <>
          <div className="px-4 pb-2 md:hidden">
            <div className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
              <button
                type="button"
                onClick={() => setMobileStatsOpen((v) => !v)}
                className="flex min-h-[42px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
                  <span className="font-semibold text-slate-800">报价结构</span>
                  <span className="text-[#B45309] font-medium">特价 {priceStructure.specialPct}%</span>
                  <span className={priceStructure.lowMarginCnt > 0 ? 'font-semibold text-[#DC2626]' : 'text-[#0F8A5F]'}>
                    红线以下 {priceStructure.lowMarginCnt} 单
                  </span>
                </div>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#2356D8]">
                  {mobileStatsOpen ? '收起' : '展开'}
                  <ChevronDown className={`h-3.5 w-3.5 transition-transform ${mobileStatsOpen ? 'rotate-180' : ''}`} />
                </span>
              </button>
              <AnimatePresence initial={false}>
                {mobileStatsOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden border-t border-[#EDF2F7]"
                  >
                    <div className="divide-y divide-[#EDF2F7] px-3.5 py-2 text-xs">
                      <div className="py-2.5">
                        <div className="mb-1.5 font-semibold text-slate-700">服务类型占比</div>
                        <CategoryBar
                          height={8}
                          unit="%"
                          segments={[
                            { label: '我司服务', value: priceStructure.ourSvcCnt, displayValue: `${priceStructure.ourSvcPct.toFixed(1)}%`, color: '#2356D8' },
                            { label: '原厂服务', value: priceStructure.vendorSvcCnt, displayValue: `${priceStructure.vendorSvcPct.toFixed(1)}%`, color: '#0F8A5F' },
                            { label: '其他/无', value: priceStructure.otherSvcCnt, displayValue: `${priceStructure.otherSvcPct.toFixed(1)}%`, color: '#94A3B8' },
                          ]}
                        />
                      </div>
                      <div className="flex items-center gap-3 py-2.5">
                        <RingGauge value={priceStructure.specialPct} size={48} strokeWidth={5} color="#D97706" />
                        <div className="flex-1 space-y-1 tabular-nums">
                          <div className="flex justify-between">
                            <span className="text-slate-500">特价审批单</span>
                            <span className="font-bold text-[#B45309]">{priceStructure.specialCnt} 单 ({priceStructure.specialPct}%)</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-slate-500">低于18%红线</span>
                            <span className={`font-bold ${priceStructure.lowMarginCnt > 0 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}`}>
                              {priceStructure.lowMarginCnt} 单
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="py-2.5">
                        <div className="mb-1.5 font-semibold text-slate-700">自产 vs 过单结构</div>
                        <CategoryBar
                          height={8}
                          unit="%"
                          segments={[
                            { label: `自产 (${priceStructure.selfCnt}单)`, value: priceStructure.selfCnt, displayValue: `${priceStructure.selfPct.toFixed(1)}%`, color: '#0F8A5F' },
                            { label: `过单 (${priceStructure.passCnt}单)`, value: priceStructure.passCnt, displayValue: `${priceStructure.passPct.toFixed(1)}%`, color: '#4338CA' },
                          ]}
                        />
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="hidden grid-cols-1 gap-3 px-4 pt-3 md:grid md:grid-cols-2 lg:grid-cols-3 lg:px-6">
            <SurfaceCard title="服务类型占比" tone="brand">
              <CategoryBar
                height={9}
                unit="%"
                segments={[
                  {
                    label: `我司服务 (${priceStructure.ourSvcCnt}单)`,
                    value: priceStructure.ourSvcCnt,
                    displayValue: `${priceStructure.ourSvcPct.toFixed(1)}%`,
                    color: '#2356D8',
                  },
                  {
                    label: `原厂服务 (${priceStructure.vendorSvcCnt}单)`,
                    value: priceStructure.vendorSvcCnt,
                    displayValue: `${priceStructure.vendorSvcPct.toFixed(1)}%`,
                    color: '#0F8A5F',
                  },
                  {
                    label: `其他/无 (${priceStructure.otherSvcCnt}单)`,
                    value: priceStructure.otherSvcCnt,
                    displayValue: `${priceStructure.otherSvcPct.toFixed(1)}%`,
                    color: '#94A3B8',
                  },
                ]}
              />
            </SurfaceCard>
            <SurfaceCard title="特价单 vs 正价单" tone="amber">
              <div className="flex items-center gap-3">
                <RingGauge value={priceStructure.specialPct} size={52} strokeWidth={5} color="#D97706" subLabel="特价" />
                <div className="min-w-0 flex-1 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="whitespace-nowrap text-slate-500">特价审批单</span>
                    <span className="whitespace-nowrap font-bold tabular-nums text-[#B45309]">
                      {priceStructure.specialCnt} 单 ({priceStructure.specialPct}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="whitespace-nowrap text-slate-500">低于18%红线</span>
                    <span className={`whitespace-nowrap font-bold tabular-nums ${priceStructure.lowMarginCnt > 0 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}`}>
                      {priceStructure.lowMarginCnt} 单
                    </span>
                  </div>
                </div>
              </div>
            </SurfaceCard>
            <SurfaceCard title="自产 vs 过单结构" tone="emerald" className="md:col-span-2 lg:col-span-1">
              <CategoryBar
                height={9}
                unit="%"
                segments={[
                  {
                    label: `自产 (${priceStructure.selfCnt}单)`,
                    value: priceStructure.selfCnt,
                    displayValue: `${priceStructure.selfPct.toFixed(1)}%`,
                    color: '#0F8A5F',
                  },
                  {
                    label: `过单 (${priceStructure.passCnt}单)`,
                    value: priceStructure.passCnt,
                    displayValue: `${priceStructure.passPct.toFixed(1)}%`,
                    color: '#4338CA',
                  },
                ]}
              />
            </SurfaceCard>
          </div>
        </>
      )}

      {/* 手机端黄金双行工具条 + 平板/桌面端单行筛选控制带 */}
      <FilterToolbar className="space-y-2 md:space-y-2.5">
        {/* 手机端（<768px）：第1行 搜索+主操作；第2行 单行横滑状态/分类胶囊 */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜编号 / 项目 / 客户"
              widthClass="w-full h-9"
              className="min-w-0 flex-1"
            />
            {remoteOp && (
              <button
                type="button"
                className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs"
                aria-label="刷新经营机会"
                disabled={opLoading || opBusy}
                onClick={() => setCustomerOpRefreshNonce((n) => n + 1)}
              >
                刷新
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (remoteOp) {
                  setOpCreateOpen(true);
                } else if (hub === 'priceApproval') {
                  openPriceCreateModal();
                } else {
                  launchTemplate();
                }
              }}
              className="oa-btn-brand h-9 shrink-0 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              {cfg.ctaLabel}
            </button>
          </div>

          {(cfg.topTabs || cfg.brandChips) && (
            <div className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1">
              {cfg.topTabs && (
                <SegmentedTabs
                  layoutId={`hub-top-mobile-${hub}`}
                  value={topTab}
                  onChange={setTopTab}
                  className="!flex-nowrap w-max"
                  options={cfg.topTabs.map((t) => ({ value: t, label: t }))}
                />
              )}
              {cfg.brandChips && (
                <SegmentedTabs
                  layoutId={`hub-brand-mobile-${hub}`}
                  value={brandChip}
                  onChange={setBrandChip}
                  className="!flex-nowrap w-max"
                  options={['全部', '华为', '深信服', 'IPG', '文亭'].map((b) => ({ value: b, label: b }))}
                />
              )}
            </div>
          )}

          <div className="relative">
            <div className="no-scrollbar -mx-1 overflow-x-auto pl-1 pr-7 pb-0.5">
              <FilterPillGroup
                layoutId={`hub-stage-mobile-${hub}`}
                value={stageTab}
                onChange={setStageTab}
                className="!flex-nowrap w-max [&>button]:shrink-0 [&>button]:whitespace-nowrap"
                options={cfg.stageTabs.map((st) => ({ value: st, label: st }))}
              />
            </div>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white via-white/80 to-transparent"
            />
          </div>
        </div>

        {/* 平板与桌面端（>=768px）：保持单行高密控制带 */}
        <div className="hidden space-y-2.5 md:block">
          {(cfg.topTabs || cfg.brandChips) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {cfg.topTabs && (
                <SegmentedTabs
                  layoutId={`hub-top-${hub}`}
                  value={topTab}
                  onChange={setTopTab}
                  options={cfg.topTabs.map((t) => ({ value: t, label: t }))}
                />
              )}
              {cfg.brandChips && (
                <SegmentedTabs
                  layoutId={`hub-brand-${hub}`}
                  value={brandChip}
                  onChange={setBrandChip}
                  options={['全部', '华为', '深信服', 'IPG', '文亭'].map((b) => ({ value: b, label: b }))}
                />
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <FilterPillGroup
              layoutId={`hub-stage-${hub}`}
              value={stageTab}
              onChange={setStageTab}
              options={cfg.stageTabs.map((st) => ({ value: st, label: st }))}
            />

            <div className="flex flex-wrap items-center gap-2">
              <SearchPillInput
                value={keyword}
                onChange={setKeyword}
                placeholder="搜索编号、项目或客户"
                widthClass="w-44 lg:w-52"
              />
              <DensityToggle value={density} onChange={setDensity} />
              {remoteOp && (
                <button type="button" className="oa-btn-ghost h-8 text-xs" aria-label="刷新经营机会"
                  disabled={opLoading || opBusy} onClick={() => setCustomerOpRefreshNonce(n => n + 1)}>
                  刷新
                </button>
              )}
              {cfg.brandChips && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_task') || WORKFLOW_TEMPLATES[0];
                      openStartWorkflow(tpl);
                    }}
                    className="oa-btn-ghost h-8 text-xs"
                  >
                    分派工单
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/application/sales/projectClueManage')}
                    className="oa-btn-ghost h-8 text-xs"
                  >
                    前往线索池
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  if (remoteOp) {
                    setOpCreateOpen(true);
                  } else if (hub === 'priceApproval') {
                    openPriceCreateModal();
                  } else {
                    launchTemplate();
                  }
                }}
                className="oa-btn-brand h-8 px-3.5 text-xs active:scale-[0.98]"
              >
                <Plus className="h-3.5 w-3.5" />
                {cfg.ctaLabel}
              </button>
            </div>
          </div>

          <SavedViewBar
            pageCode={`hub-${hub}`}
            currentFilters={{ topTab, stageTab, brandChip, keyword }}
            onApplyView={(filters) => {
              if (typeof filters.topTab === 'string') setTopTab(filters.topTab);
              if (typeof filters.stageTab === 'string') setStageTab(filters.stageTab);
              if (typeof filters.brandChip === 'string') setBrandChip(filters.brandChip);
              if (typeof filters.keyword === 'string') setKeyword(filters.keyword);
            }}
            className="border-t border-[#EDF2F7] pt-1.5"
          />
        </div>
      </FilterToolbar>

      {/* 手机端精工商业卡片流（单层白卡 + 浅铂核心微条 + 一键推进/审批/详情） */}
      <div className="space-y-2.5 px-4 pb-5 pt-3 md:hidden">
        {filtered.length === 0 ? (
          (remoteOp && opLoading && !opError) ||
          (hub === 'priceApproval' && API_MODE === 'remote' && priceListLoading) ? (
            <div className="space-y-2.5" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-2.5 rounded-xl border border-[#DCE4F0] bg-white p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 space-y-1.5">
                      <span className="oa-skeleton block h-4 w-3/4 rounded" />
                      <span className="oa-skeleton block h-3 w-1/2 rounded" />
                    </div>
                    <span className="oa-skeleton h-5 w-14 rounded-full" />
                  </div>
                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2">
                    <span className="oa-skeleton h-7 rounded" />
                    <span className="oa-skeleton h-7 rounded" />
                    <span className="oa-skeleton h-7 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-[#DCE4F0] bg-white px-4 py-10 text-center">
              <div className="text-sm font-semibold text-slate-700">
                {remoteOp && opError ? '经营机会加载失败' : '暂无匹配单据'}
              </div>
              {(stageTab !== '全部' || keyword || brandChip !== '全部') && (
                <button
                  type="button"
                  onClick={() => {
                    setStageTab('全部');
                    setBrandChip('全部');
                    setKeyword('');
                  }}
                  className="oa-btn-ghost mt-3 h-9 px-3.5 text-xs active:scale-[0.98]"
                >
                  重置筛选条件
                </button>
              )}
            </div>
          )
        ) : (
          filtered.map((row) => {
            const priceMeta = hub === 'priceApproval' ? priceDetailsById[row.id] : undefined;
            const priceMetrics =
              hub === 'priceApproval' ? resolvePriceRowMetrics(row, priceMeta) : null;
            const stageIdx = linearStages.indexOf(row.status);
            const canQuickAdvance =
              hub !== 'priceApproval' &&
              hub !== 'renewProject' &&
              stageIdx >= 0 &&
              stageIdx < linearStages.length - 1;
            const openRowDrawer = () => {
              setActiveRowId(row.id);
              setRemarkDraft(hub === 'priceApproval' ? '' : row.extra || '');
              setPayAmountInput('');
              setPayRemarkInput('');
            };

            return (
              <article
                key={row.id}
                onClick={openRowDrawer}
                className="cursor-pointer rounded-xl border border-[#DCE4F0] bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] active:bg-[#FAFBFD]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h3 className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900">
                      {row.title}
                    </h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      {hub === 'priceApproval' && row.brand && <VendorLogo brand={row.brand} size="xs" />}
                      {hub === 'priceApproval' && <StatusBadge value={row.businessType || '自产'} />}
                      <span className="truncate text-[11.5px] text-slate-500">{row.customer}</span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <StatusBadge value={row.status} />
                  </div>
                </div>

                {hub === 'priceApproval' && priceMetrics ? (
                  <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">含税额</div>
                      <div className="mt-0.5 truncate text-[12.5px] font-bold tabular-nums text-slate-900">
                        {row.amount ? `¥${(row.amount / 10000).toFixed(1)}万` : '—'}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">净毛利</div>
                      <div
                        className={`mt-0.5 truncate text-[12px] font-semibold tabular-nums ${
                          priceMetrics.masked
                            ? 'text-slate-400'
                            : priceMetrics.grossProfitAmount < 0
                            ? 'text-[#DC2626]'
                            : 'text-[#0F8A5F]'
                        }`}
                      >
                        {priceMetrics.masked
                          ? '已隐藏'
                          : `${priceMetrics.grossProfitAmount < 0 ? '-' : ''}¥${(
                              Math.abs(priceMetrics.grossProfitAmount) / 10000
                            ).toFixed(1)}万`}
                      </div>
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[10px] text-slate-400">毛利率</div>
                      <div className="mt-0.5">
                        {priceMetrics.masked ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={`inline-flex rounded-full px-1.5 py-0.5 text-[10.5px] font-bold tabular-nums ${
                              priceMetrics.isBelowRedline
                                ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                            }`}
                          >
                            {priceMetrics.marginRate.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2.5 grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">金额</div>
                      <div className="mt-0.5 truncate text-[12.5px] font-bold tabular-nums text-slate-900">
                        {hub === 'customerOp' && customerOpAmountMasked
                          ? '已隐藏'
                          : row.amount
                          ? `¥${(row.amount / 10000).toFixed(1)}万`
                          : '—'}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">推进进度</div>
                      <div className="mt-1">
                        {row.progress !== undefined ? (
                          <ProgressBar value={row.progress} widthClass="w-12" />
                        ) : (
                          <span className="font-medium text-slate-700">{row.status}</span>
                        )}
                      </div>
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[10px] text-slate-400">单据日期</div>
                      <div className="mt-0.5 truncate font-medium tabular-nums text-slate-600">
                        {row.date}
                      </div>
                    </div>
                  </div>
                )}

                {hub !== 'priceApproval' && row.extra && (
                  <p className="mt-2 line-clamp-1 text-[11.5px] text-slate-500">{row.extra}</p>
                )}

                <div
                  className="mt-3 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs text-slate-600">
                    <AvatarChip name={row.owner} showName size="sm" />
                    {hub === 'priceApproval' && (
                      <span className="text-[11px] tabular-nums text-slate-400">{row.date}</span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {canQuickAdvance && (
                      <button
                        type="button"
                        disabled={hub === 'customerOp' && opBusy}
                        onClick={() => {
                          if (hub === 'customerOp') {
                            void handleCustomerOpAdvance(row);
                          } else {
                            advanceHubStage(hub, row.id, linearStages);
                          }
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#EEF3FF] px-2.5 text-[11.5px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]"
                      >
                        <span>推进</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openRowDrawer}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#2356D8] px-3 text-xs font-semibold text-white shadow-xs transition active:bg-[#1B44B0]"
                    >
                      <span>
                        {hub === 'salesContracts'
                          ? '核销/详情'
                          : hub === 'priceApproval'
                          ? '毛利评估'
                          : '详情'}
                      </span>
                      {hub === 'priceApproval' && <ArrowRight className="h-3 w-3" />}
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-[11.5px] tabular-nums text-slate-500">
          <span>
            显示 <strong className="text-slate-900">{filtered.length}</strong> / {rows.length} 条
          </span>
          <div className="flex items-center gap-3">
            {summaryStats.totalAmount > 0 && !(remoteOp && customerOpAmountMasked) && (
              <span>
                汇总 <strong className="text-[#2356D8]">¥{(summaryStats.totalAmount / 10000).toFixed(1)}万</strong>
              </span>
            )}
            <span>
              达标率 <strong className="text-[#0F8A5F]">{progressMetric}%</strong>
            </span>
          </div>
        </div>
      </div>

      {/* 平板端优先级列分层 + 桌面端商业化浮卡数据表 */}
      <DataTableCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table
            className={
              hub === 'priceApproval'
                ? 'oa-table w-full text-[12.5px] xl:table-fixed xl:min-w-[1040px]'
                : 'oa-table w-full text-[13px] xl:min-w-[880px]'
            }
          >
            <thead>
              <tr>
                <SortableTh
                  label="项目与编号"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className={hub === 'priceApproval' ? 'pl-4 pr-2' : 'pl-4 pr-2 lg:pl-5 lg:pr-3'}
                />
                <SortableTh
                  label="客户名称"
                  sortKey="customer"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className={hub === 'priceApproval' ? 'w-[104px] px-2 xl:w-[13%]' : 'w-[128px] px-2 lg:w-auto lg:px-3'}
                />
                <th
                  className={
                    hub === 'priceApproval'
                      ? 'hidden w-[84px] whitespace-nowrap px-2 py-2.5 lg:table-cell'
                      : 'hidden whitespace-nowrap px-3 py-2.5 lg:table-cell'
                  }
                >
                  负责人
                </th>
                <SortableTh
                  label={hub === 'priceApproval' ? '含税额' : '金额'}
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className={hub === 'priceApproval' ? 'w-[92px] px-2' : 'whitespace-nowrap px-2 lg:px-3'}
                />
                {hub === 'priceApproval' && (
                  <>
                    <th className="hidden w-[88px] whitespace-nowrap px-2 py-2.5 text-right xl:table-cell">采购成本</th>
                    <th className="hidden w-[60px] whitespace-nowrap px-2 py-2.5 text-right xl:table-cell">折扣</th>
                    <th className="hidden w-[86px] whitespace-nowrap px-2 py-2.5 text-right lg:table-cell">净毛利</th>
                    <SortableTh
                      label="毛利率"
                      sortKey="marginRate"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      align="right"
                      className="w-[68px] px-2 lg:w-[74px]"
                    />
                  </>
                )}
                <SortableTh
                  label={hub === 'priceApproval' ? '状态' : '阶段与进展'}
                  sortKey="progress"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className={hub === 'priceApproval' ? 'w-[78px] px-2 lg:w-[82px]' : 'whitespace-nowrap px-2 lg:px-3'}
                />
                {hub !== 'priceApproval' && <th className="hidden whitespace-nowrap px-3 py-2.5 lg:table-cell">说明</th>}
                <SortableTh
                  label="日期"
                  sortKey="date"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className={hub === 'priceApproval' ? 'hidden w-[82px] px-2 xl:table-cell' : 'hidden px-3 xl:table-cell'}
                />
                <th
                  className={
                    hub === 'priceApproval'
                      ? 'w-[84px] whitespace-nowrap pl-1 pr-3 py-2.5 text-right lg:w-[86px] lg:pl-2 lg:pr-4'
                      : 'whitespace-nowrap pl-2 pr-4 py-2.5 text-right lg:pl-3 lg:pr-5'
                  }
                >
                  操作
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                (remoteOp && opLoading && !opError) ||
                (hub === 'priceApproval' && API_MODE === 'remote' && priceListLoading) ? (
                  <TableSkeletonRows cols={hub === 'priceApproval' ? 11 : 8} rows={6} />
                ) : (
                  <TableEmptyState
                    colSpan={hub === 'priceApproval' ? 11 : 8}
                    title={remoteOp && opError ? '经营机会加载失败' : '暂无匹配单据'}
                    onReset={
                      stageTab !== '全部' || keyword || brandChip !== '全部'
                        ? () => {
                            setStageTab('全部');
                            setBrandChip('全部');
                            setKeyword('');
                          }
                        : undefined
                    }
                  />
                )
              ) : (
                filtered.map((row) => {
                  const priceMeta = hub === 'priceApproval' ? priceDetailsById[row.id] : undefined;
                  const priceMetrics =
                    hub === 'priceApproval' ? resolvePriceRowMetrics(row, priceMeta) : null;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setActiveRowId(row.id);
                        setRemarkDraft(hub === 'priceApproval' ? '' : row.extra || '');
                        setPayAmountInput('');
                        setPayRemarkInput('');
                      }}
                      className="oa-row group cursor-pointer"
                    >
                      <td
                        className={
                          hub === 'priceApproval'
                            ? `max-w-[235px] pl-4 pr-2 lg:max-w-none ${cellPy}`
                            : `max-w-[190px] pl-4 pr-2 lg:max-w-[260px] lg:pl-5 lg:pr-3 ${cellPy}`
                        }
                      >
                        <div
                          className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]"
                          title={row.title}
                        >
                          {row.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="shrink-0">
                            <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          </span>
                          {hub === 'priceApproval' && row.brand && (
                            <VendorLogo brand={row.brand} size="xs" />
                          )}
                          {hub === 'priceApproval' && (
                            <StatusBadge value={row.businessType || '自产'} />
                          )}
                          {hub === 'projectDelivery' && row.deliveryChecks && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                row.deliveryChecks.every(Boolean)
                                  ? 'bg-emerald-50 text-[#0F8A5F]'
                                  : 'bg-amber-50 text-[#B45309]'
                              }`}
                            >
                              文档 {row.deliveryChecks.filter(Boolean).length}/4
                            </span>
                          )}
                        </div>
                      </td>
                      <td
                        className={
                          hub === 'priceApproval'
                            ? `max-w-[104px] px-2 xl:max-w-none ${cellPy} text-xs text-slate-600`
                            : `max-w-[128px] px-2 lg:max-w-[200px] lg:px-3 ${cellPy} text-xs text-slate-600`
                        }
                      >
                        <div className="truncate" title={row.customer}>
                          {row.customer}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-slate-400 lg:hidden">
                          {row.owner}
                        </div>
                      </td>
                      <td
                        className={`hidden whitespace-nowrap lg:table-cell ${
                          hub === 'priceApproval' ? 'px-2' : 'px-3'
                        } ${cellPy} text-xs font-medium text-slate-700`}
                      >
                        <AvatarChip name={row.owner} showName />
                      </td>
                      <td
                        className={`whitespace-nowrap ${
                          hub === 'priceApproval' ? 'px-2' : 'px-2 lg:px-3'
                        } ${cellPy} text-right text-xs`}
                      >
                        {hub === 'customerOp' && customerOpAmountMasked ? (
                          <span className="text-slate-400">已隐藏</span>
                        ) : (
                          <AmountCell value={row.amount} />
                        )}
                      </td>
                      {hub === 'priceApproval' && priceMetrics && (
                        <>
                          <td
                            className={`hidden whitespace-nowrap px-2 xl:table-cell ${cellPy} text-right text-xs tabular-nums text-slate-600`}
                          >
                            {priceMetrics.masked
                              ? '已隐藏'
                              : `¥${priceMetrics.purchaseAmount.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
                          </td>
                          <td
                            className={`hidden whitespace-nowrap px-2 xl:table-cell ${cellPy} text-right text-xs font-semibold tabular-nums text-[#1D46B8]`}
                          >
                            {API_MODE === 'remote' && row.salesDiscountRate == null ? '—' : priceMetrics.salesDiscountRate.toFixed(1) + '%'}
                          </td>
                          <td
                            className={`hidden whitespace-nowrap px-2 lg:table-cell ${cellPy} text-right text-xs font-semibold tabular-nums ${
                              priceMetrics.grossProfitAmount < 0
                                ? 'text-[#DC2626]'
                                : 'text-[#0F8A5F]'
                            }`}
                          >
                            {priceMetrics.masked
                              ? '已隐藏'
                              : `${priceMetrics.grossProfitAmount < 0 ? '-' : ''}¥${Math.abs(
                                  priceMetrics.grossProfitAmount
                                ).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`}
                          </td>
                          <td
                            className={`whitespace-nowrap px-2 ${cellPy} text-right text-xs font-bold tabular-nums`}
                          >
                            {priceMetrics.masked ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <span
                                className={`inline-flex items-center rounded-full px-2 py-0.5 ${
                                  priceMetrics.isBelowRedline
                                    ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                    : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                                }`}
                              >
                                {priceMetrics.marginRate.toFixed(1)}%
                              </span>
                            )}
                          </td>
                        </>
                      )}
                      <td
                        className={`whitespace-nowrap ${
                          hub === 'priceApproval' ? 'px-2' : 'px-2 lg:px-3'
                        } ${cellPy}`}
                      >
                        <div className="flex items-center gap-1.5 lg:gap-2">
                          <StatusBadge value={row.status} />
                          {hub !== 'priceApproval' && row.progress !== undefined && (
                            <ProgressBar value={row.progress} widthClass="w-10 lg:w-14" />
                          )}
                        </div>
                      </td>
                      {hub !== 'priceApproval' && (
                        <td className={`hidden px-3 lg:table-cell ${cellPy} text-xs text-slate-600`}>{row.extra || '-'}</td>
                      )}
                      <td
                        className={`hidden whitespace-nowrap xl:table-cell ${
                          hub === 'priceApproval' ? 'px-2' : 'px-3'
                        } ${cellPy} text-xs tabular-nums text-slate-400`}
                      >
                        {row.date}
                      </td>
                      <td
                        className={`whitespace-nowrap ${
                          hub === 'priceApproval' ? 'pl-1 pr-3 lg:pl-2 lg:pr-4' : 'pl-2 pr-4 lg:pl-3 lg:pr-5'
                        } ${cellPy} text-right`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {hub !== 'priceApproval' && !remoteOp && (
                            <button
                              type="button"
                              onClick={() => pushToast(`已提醒 ${row.owner} 跟进 ${row.code}`, 'info')}
                              className="hidden rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 opacity-0 transition hover:bg-[#EDF2F7] hover:text-slate-900 group-hover:opacity-100 xl:inline-flex"
                            >
                              催办
                            </button>
                          )}
                          {hub === 'priceApproval' ? (
                            <ActionPill
                              onClick={() => {
                                setActiveRowId(row.id);
                                setRemarkDraft('');
                                setPayAmountInput('');
                                setPayRemarkInput('');
                              }}
                            >
                              毛利评估
                            </ActionPill>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveRowId(row.id);
                                setRemarkDraft(row.extra || '');
                                setPayAmountInput('');
                                setPayRemarkInput('');
                              }}
                              className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-3 py-1 text-xs font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#2356D8] hover:text-white"
                            >
                              {hub === 'salesContracts' ? '核销/详情' : '详情'}
                            </button>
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
        <TableFooter
          total={rows.length}
          filteredTotal={filtered.length}
          summaryMetrics={
            summaryStats.totalAmount > 0 && !(remoteOp && customerOpAmountMasked)
              ? [
                  {
                    label: '汇总金额',
                    value: `¥${summaryStats.totalAmount.toLocaleString('zh-CN')}`,
                    tone: 'brand',
                  },
                  {
                    label: hub === 'salesContracts' ? '回款率' : '平均进度',
                    value: `${progressMetric}%`,
                    tone: 'emerald',
                  },
                ]
              : [
                  {
                    label: '达标率',
                    value: `${progressMetric}%`,
                    tone: 'emerald',
                  },
                ]
          }
        />
      </DataTableCard>

      {remoteOp && (
        <CustomerOpportunityModal open={opCreateOpen} onClose={() => setOpCreateOpen(false)}
          onCreated={() => {
            setOpCreateOpen(false);
            setStageTab('全部');
            setKeyword('');
            setCustomerOpRefreshNonce(n => n + 1);
            pushToast('经营机会已创建', 'success');
          }} />
      )}

      {/* 真实专属单据流转与门禁核销抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => { if (!remoteOp || !opBusy) setActiveRowId(null); }}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        badge={activeRow ? <StatusBadge value={activeRow.status} /> : undefined}
        tone={
          activeRow?.status === '已完成' || activeRow?.status === '完成'
            ? 'emerald'
            : 'brand'
        }
        widthClass={hub === 'priceApproval' ? 'max-w-5xl' : 'max-w-2xl'}
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
        footer={
          activeRow ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (remoteOp && opBusy) return;
                    const rowCopy = activeRow;
                    setActiveRowId(null);
                    if (hub === 'priceApproval') {
                      openPriceCreateModal(rowCopy.linkedProjectId);
                    } else {
                      launchTemplate(rowCopy);
                    }
                  }}
                  className="oa-btn-ghost text-xs"
                >
                  {hub === 'priceApproval' ? '重新发起报价' : '发起关联流程'}
                </button>
                {hub === 'customerOp' && !activeRow.extra?.includes('已转销售线索') &&
                  (!remoteOp || (!convertedOps.includes(activeRow.id) && !['机会成交', '机会关闭'].includes(activeRow.status))) && (
                  <button
                    type="button"
                    disabled={opBusy}
                    onClick={() => void handleCustomerOpConvertLead(activeRow)}
                    className="oa-btn-subtle text-xs disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {customerOpConvertingId === activeRow.id ? '转入中...' : '一键转销售线索'}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {hub !== 'priceApproval' && (
                  <button
                    type="button"
                    disabled={remoteOp && opBusy}
                    onClick={() => remoteOp ? void saveOpNote(activeRow) : updateHubRow(hub, activeRow.id, { extra: remarkDraft })}
                    className="oa-btn-ghost text-xs"
                  >
                    {remoteOp && customerOpActionLoading === 'note' ? '保存中…' : '保存说明'}
                  </button>
                )}
                {hub === 'priceApproval' &&
                  (API_MODE !== 'remote' || priceDetailsById[activeRow.id]?.pendingTaskId ||
                    (user?.isAdmin && !priceDetailsById[activeRow.id]?.workflowId)) &&
                  (activeRow.status === '审批中' || activeRow.status === '审批草稿') && (
                    <>
                      <button
                        type="button"
                        disabled={priceActionLoading !== null}
                        onClick={() => void handlePriceDecision('reject')}
                        className="oa-btn-ghost border-rose-200 text-xs text-[#DC2626] hover:border-rose-300 hover:bg-rose-50 hover:text-[#BE123C]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        {priceActionLoading === 'reject' ? '提交中...' : '驳回修订'}
                      </button>
                      <button
                        type="button"
                        disabled={priceActionLoading !== null}
                        onClick={() => void handlePriceDecision('approve')}
                        className="oa-btn-brand text-xs"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {priceActionLoading === 'approve' ? '提交中...' :
                          priceDetailsById[activeRow.id]?.pendingTaskAction === 'forceComplete' ? '强制完成审批' : '审批通过'}
                      </button>
                    </>
                  )}
                {hub === 'renewProject' && (activeRow.progress || 0) < 100 && (
                  <button
                    type="button"
                    onClick={() => confirmRenewalWin(activeRow.id)}
                    className="oa-btn-brand text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    核验续约赢单
                  </button>
                )}
                {hub !== 'renewProject' &&
                  hub !== 'priceApproval' &&
                  linearStages.indexOf(activeRow.status) >= 0 &&
                  linearStages.indexOf(activeRow.status) < linearStages.length - 1 && (
                    <button
                      type="button"
                      disabled={hub === 'customerOp' && opBusy}
                      onClick={() => {
                        if (hub === 'customerOp') {
                          void handleCustomerOpAdvance(activeRow);
                        } else {
                          advanceHubStage(hub, activeRow.id, linearStages);
                        }
                      }}
                      className="oa-btn-brand text-xs"
                    >
                      <span>
                        {hub === 'customerOp' && customerOpActionLoading === 'stage'
                          ? '推进中...'
                          : `推进至「${linearStages[linearStages.indexOf(activeRow.status) + 1]}」`}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
              </div>
            </div>
          ) : null
        }
      >
        {activeRow && (
          <div className="space-y-4 text-xs">
            {hub === 'priceApproval' ? (
              (() => {
                const activeMeta = activePriceMeta?.id === activeRow.id ? activePriceMeta : priceDetailsById[activeRow.id];
                if (API_MODE === 'remote' && !activeMeta) return null;
                const stepIdx = Math.max(0, linearStages.indexOf(activeRow.status));
                const isAllDone = activeRow.status === '审批完成';
                const rowMetrics = resolvePriceRowMetrics(activeRow, activeMeta);
                return (
                  <>
                    {/* 扁平化单层头部信息条（整合 3 步状态轨 + 单据元数据，彻底去多层套盒） */}
                    <div className="rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:px-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto pb-0.5">
                          {linearStages.map((stage, idx) => {
                            const done = isAllDone || idx < stepIdx;
                            const curr = !isAllDone && idx === stepIdx && activeRow.status === stage;
                            return (
                              <React.Fragment key={stage}>
                                {idx > 0 && (
                                  <span
                                    className={`h-[1.5px] w-6 rounded-full ${
                                      done ? 'bg-[#0F8A5F]' : 'bg-[#E2E8F0]'
                                    }`}
                                  />
                                )}
                                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                                  <span
                                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                                      done
                                        ? 'bg-[#0F8A5F] text-white'
                                        : curr
                                        ? 'bg-[#2356D8] text-white ring-2 ring-[#2356D8]/20'
                                        : 'bg-[#F1F5F9] text-slate-400'
                                    }`}
                                  >
                                    {done ? <Check className="h-3 w-3 stroke-[2.8]" /> : idx + 1}
                                  </span>
                                  <span
                                    className={`text-[11.5px] ${
                                      curr
                                        ? 'font-bold text-[#1D46B8]'
                                        : done
                                        ? 'font-semibold text-slate-800'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    {stage}
                                  </span>
                                </span>
                              </React.Fragment>
                            );
                          })}
                        </div>
                        {activeMeta?.currentNodeName && (
                          <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8]">
                            当前节点：{activeMeta.currentNodeName}
                          </span>
                        )}
                      </div>

                      <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[#EDF2F7] pt-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-x-6">
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400">单号</span>
                          <span className="font-mono font-semibold text-slate-800">
                            {activeRow.code}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400">负责人</span>
                          <AvatarChip name={activeRow.owner} size="sm" showName />
                        </div>
                        {activeRow.brand && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-400">主品牌</span>
                            <VendorLogo brand={activeRow.brand} size="xs" showName />
                          </div>
                        )}
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400">含税总额</span>
                          <span className="font-bold tabular-nums text-[#2356D8]">
                            {activeRow.amount ? `¥${activeRow.amount.toLocaleString('zh-CN')}` : '-'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400">日期</span>
                          <span className="tabular-nums text-slate-700">{activeRow.date}</span>
                        </div>
                      </div>
                    </div>

                    <PriceApprovalDecisionPanel
                      docNo={activeRow.code}
                      customerName={activeRow.customer}
                      projectName={activeRow.title}
                      brand={activeRow.brand}
                      salesAmount={rowMetrics.salesAmount}
                      purchaseAmount={rowMetrics.masked ? undefined : rowMetrics.purchaseAmount}
                      marginRate={rowMetrics.masked ? undefined : rowMetrics.marginRate}
                      expenseEstimate={rowMetrics.expenseEstimate}
                      redlineRate={rowMetrics.redlineRate}
                      salesDiscountRate={rowMetrics.salesDiscountRate}
                      purchaseDiscountRate={rowMetrics.purchaseDiscountRate}
                      financials={activeMeta?.financials}
                      items={activeMeta?.items}
                      backendIncl={activeMeta?.backendIncl}
                      backendExcl={activeMeta?.backendExcl}
                      masked={rowMetrics.masked}
                    />
                  </>
                );
              })()
            ) : (
              <>
                {/* 贯通式阶段进度轨 */}
                {linearStages.length > 0 && (
                  <DrawerStepRail
                    steps={linearStages.map((stage) => ({ key: stage, label: stage }))}
                    currentIndex={Math.max(0, linearStages.indexOf(activeRow.status))}
                    completedAll={
                      linearStages.indexOf(activeRow.status) === linearStages.length - 1
                    }
                  />
                )}

                <DrawerSection
                  title="单据核心信息"
                  icon={<FileText className="h-3.5 w-3.5" />}
                  tone="brand"
                  badge={
                    activeRow.progress !== undefined ? (
                      <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-bold text-[#2356D8]">
                        {activeRow.progress}%
                      </span>
                    ) : undefined
                  }
                >
                  <DrawerKvGrid
                    cols={2}
                    items={[
                      {
                        label: '单据编号',
                        value: <span className="font-mono">{activeRow.code}</span>,
                      },
                      {
                        label: '负责人',
                        value: <AvatarChip name={activeRow.owner} size="sm" showName />,
                      },
                      {
                        label: remoteOp ? '预计金额' : '含税金额',
                        value: (
                          <span className="tabular-nums text-[#2356D8]">
                            {hub === 'customerOp' && customerOpAmountMasked
                              ? '已隐藏'
                              : activeRow.amount || (remoteOp && activeRow.amount === 0)
                              ? `¥${activeRow.amount?.toLocaleString('zh-CN')}`
                              : '-'}
                          </span>
                        ),
                      },
                      {
                        label: '单据日期',
                        value: <span className="tabular-nums text-slate-700">{activeRow.date}</span>,
                      },
                    ]}
                  />
                </DrawerSection>
              </>
            )}

            {hub === 'purchaseContracts' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] p-3.5">
                <div>
                  <div className="font-semibold text-slate-800">
                    上游采购 ERP / 金蝶应付联动
                    {activeRow.linkedContractCode && (
                      <span className="ml-2 font-mono text-[11px] font-normal text-[#1D46B8]">
                        关联销售单：{activeRow.linkedContractCode}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {activeRow.erpSynced
                      ? '已同步至 ERP 采购与应付台账'
                      : '尚未同步至 ERP 采购台账'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => syncContractToErp(activeRow.id, 'purchaseContracts')}
                  className="oa-btn-brand h-7 px-3 text-[11.5px]"
                >
                  {activeRow.erpSynced ? '重推 ERP/财务' : '一键同步 ERP'}
                </button>
              </div>
            )}

            {/* 项目交付 4 项验收文档核对 */}
            {hub === 'projectDelivery' && (
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#F8FAFC] px-3.5 py-2.5">
                  <span className="font-semibold text-slate-800">验收文档清单（齐备 4 项可结项）</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                      deliveryCheckedCount === 4
                        ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                        : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                    }`}
                  >
                    {deliveryCheckedCount === 4 ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    已核验 {deliveryCheckedCount}/4
                  </span>
                </div>
                <div className="grid grid-cols-1 divide-y divide-[#EDF2F7] sm:grid-cols-2 sm:divide-x">
                  {DELIVERY_CHECK_LABELS.map((doc, idx) => (
                    <label
                      key={doc}
                      className={`flex cursor-pointer items-center gap-2 px-3.5 py-2.5 transition ${
                        deliveryChecks[idx]
                          ? 'bg-emerald-50/40 text-[#0F8A5F]'
                          : 'bg-white text-slate-700 hover:bg-[#FAFBFD]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(deliveryChecks[idx])}
                        onChange={() => toggleDeliveryCheck(activeRow.id, idx)}
                        className="accent-[#0F8A5F]"
                      />
                      <span className="font-medium">{doc}</span>
                    </label>
                  ))}
                </div>
                {deliveryCheckedCount < 4 && (
                  <p className="border-t border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2 text-[11px] text-[#B45309]">
                    齐备全部 4 项验收件后即可结项。
                  </p>
                )}
              </div>
            )}

            {/* 续费核验项 */}
            {hub === 'renewProject' && (
              <div className="overflow-hidden rounded-xl border border-amber-200/80 bg-white">
                <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50/50 px-3.5 py-2.5">
                  <span className="font-semibold text-amber-900">续签前核验项</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-amber-800 ring-1 ring-amber-200">
                    {renewalChecks.filter(Boolean).length}/2 已核定
                  </span>
                </div>
                <div className="divide-y divide-[#EDF2F7] text-[11.5px] text-slate-700">
                  {RENEWAL_CHECK_LABELS.map((label, idx) => (
                    <label
                      key={label}
                      className="flex cursor-pointer items-center gap-2 px-3.5 py-2.5 transition hover:bg-amber-50/25"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(renewalChecks[idx])}
                        onChange={() => toggleRenewalCheck(activeRow.id, idx)}
                        className="accent-[#D97706]"
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                {!renewalCheckedAll && (
                  <p className="border-t border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2 text-[11px] text-amber-800">
                    核验通过后自动生成续约合同。
                  </p>
                )}
              </div>
            )}

            {/* 销售合同回款核销（单层白卡 + 细分割线，去多层套盒） */}
            {hub === 'salesContracts' && (
              <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] bg-[#F8FAFC]">
                  <div className="px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">已核销回款</div>
                    <div className="mt-0.5 font-bold tabular-nums text-[#0F8A5F]">
                      ¥{activeReceived.toLocaleString('zh-CN')}
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">待收余额</div>
                    <div className="mt-0.5 font-bold tabular-nums text-[#DC2626]">
                      ¥{activeRemaining.toLocaleString('zh-CN')}
                    </div>
                  </div>
                  <div className="px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500">回款比例</div>
                    <div className="mt-0.5 font-bold tabular-nums text-[#1D46B8]">
                      {activeRow.progress ?? 0}%
                    </div>
                  </div>
                </div>

                {activeRemaining > 0 ? (
                  <div className="border-t border-[#EDF2F7] p-3.5">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                        <Banknote className="h-3.5 w-3.5 text-[#0F8A5F]" />
                        登记回款核销
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPayAmountInput(String(Math.min(activeRemaining, Math.round((activeRow.amount || 0) * 0.3))))
                          }
                          className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8] transition hover:bg-[#E0E9FF] active:scale-[0.98]"
                        >
                          30% 节点款
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayAmountInput(String(activeRemaining))}
                          className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-[#0F8A5F] transition hover:bg-emerald-100 active:scale-[0.98]"
                        >
                          结清尾款
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                      <input
                        type="number"
                        value={payAmountInput}
                        onChange={(e) => setPayAmountInput(e.target.value)}
                        placeholder={`最高可核销 ¥${activeRemaining.toLocaleString('zh-CN')}`}
                        className="oa-input h-8 py-1 text-xs tabular-nums sm:col-span-5"
                      />
                      <input
                        value={payRemarkInput}
                        onChange={(e) => setPayRemarkInput(e.target.value)}
                        placeholder="摘要备注（如：到货款60%对公入账）"
                        className="oa-input h-8 py-1 text-xs sm:col-span-4"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const ok = recordContractPayment(activeRow.id, Number(payAmountInput), payRemarkInput);
                          if (ok) {
                            setPayAmountInput('');
                            setPayRemarkInput('');
                          }
                        }}
                        className="oa-btn-brand h-8 justify-center px-3 text-xs active:scale-[0.98] sm:col-span-3"
                      >
                        核销入账
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 border-t border-[#EDF2F7] bg-emerald-50/50 px-3.5 py-2.5 font-medium text-[#0F8A5F]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    合同回款已全部核销，凭证已归档。
                  </div>
                )}
              </div>
            )}

            <DrawerSection
              title={hub === 'priceApproval' ? '审批意见' : '进展说明与跟进记录'}
              icon={<CheckCircle2 className="h-3.5 w-3.5" />}
              tone="cyan"
            >
              <textarea
                rows={3}
                disabled={remoteOp && opBusy}
                value={remarkDraft}
                onChange={(e) => setRemarkDraft(e.target.value)}
                className="oa-input"
                placeholder={
                  hub === 'priceApproval'
                    ? '填写审批意见或价格说明，提交审批/驳回时一并附带...'
                    : '记录最新跟进情况...'
                }
              />
            </DrawerSection>
          </div>
        )}
      </Drawer>
      {/* 发起价格审批弹窗（直连 POST /api/v1/sales/price-approvals） */}
      {hub === 'priceApproval' && (
        <Modal
          open={priceCreateOpen}
          onClose={() => {
            if (!priceCreateSubmitting) setPriceCreateOpen(false);
          }}
          title="发起价格审批"
          icon={<Calculator className="h-4 w-4" />}
          tone="brand"
          maxWidthClass="max-w-4xl"
          footerLeft={
            <div className="flex w-full flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] tabular-nums sm:w-auto sm:gap-x-3 sm:text-xs">
              <span className="text-slate-500">
                含税总额 <strong className="text-slate-900">¥{priceCreatePreview.salesAmount.toLocaleString('zh-CN')}</strong>
              </span>
              {missingCost ? <span className="font-medium text-[#B45309]">采购单价待填写</span> : <>
              <span className="text-slate-500">
                净毛利{' '}
                <strong
                  className={
                    priceCreatePreview.grossProfitAmount < 0 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'
                  }
                >
                  ¥{priceCreatePreview.grossProfitAmount.toLocaleString('zh-CN')}
                </strong>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-bold ${
                  API_MODE === 'remote' ? 'bg-[#EEF3FF] text-[#2356D8]' : priceCreatePreview.isHealthy
                    ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                    : 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                }`}
              >
                预估毛利率 {priceCreatePreview.grossMarginRate.toFixed(1)}%
                {API_MODE !== 'remote' && !priceCreatePreview.isHealthy ? `（低于 ${DEFAULT_MARGIN_REDLINE}% 红线）` : ''}
              </span>
              </>}
            </div>
          }
          footer={
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
              <button
                type="button"
                disabled={priceCreateSubmitting}
                onClick={() => setPriceCreateOpen(false)}
                className="oa-btn-ghost min-h-[36px] justify-center text-xs sm:min-h-[32px]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={priceCreateSubmitting || !selectedPriceProject}
                onClick={() => void handleSubmitPriceApproval()}
                className="oa-btn-brand min-h-[36px] justify-center text-xs disabled:opacity-50 sm:min-h-[32px]"
              >
                <Check className="h-3.5 w-3.5" />
                {priceCreateSubmitting ? '提交中...' : '提交价格审批'}
              </button>
            </div>
          }
        >
          <div className="space-y-4 text-xs">
            {priceCreateError && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[#BE123C]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{priceCreateError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-8">
                <label className="mb-1.5 block font-semibold text-slate-700">
                  关联销售项目 <span className="text-[#DC2626]">*</span>
                </label>
                <select
                  value={priceProjectId}
                  onChange={(e) => handleSelectPriceProject(e.target.value)}
                  className="oa-input h-9 text-xs"
                >
                  {priceProjectOptions.length === 0 ? (
                    <option value="">暂无可关联的在跟项目</option>
                  ) : (
                    priceProjectOptions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.customerName}（{p.stage} / ¥{(p.expectedAmount / 10000).toFixed(1)}万）
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1.5 block font-semibold text-slate-700">预估项目费用（元）</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={priceExpenseInput}
                  onChange={(e) => setPriceExpenseInput(e.target.value)}
                  placeholder="0"
                  className="oa-input h-9 text-right text-xs tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
              </div>
            </div>

            {selectedPriceProject && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-[11.5px] text-slate-600">
                <span>
                  客户：<strong className="text-slate-900">{selectedPriceProject.customerName}</strong>
                </span>
                <span>
                  负责人：<strong className="text-slate-900">{selectedPriceProject.salesOwner}</strong>
                </span>
                <span>
                  阶段：<strong className="text-[#1D46B8]">{selectedPriceProject.stage}</strong>
                </span>
                <span>
                  单据类型：
                  <strong className={priceCreatePreview.isSpecialPrice === '特价单' ? 'text-[#B45309]' : 'text-[#0F8A5F]'}>
                    {priceCreatePreview.isSpecialPrice}
                  </strong>
                </span>
              </div>
            )}

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="font-semibold text-slate-800">
                  产品报价明细（{priceItems.length} 项）
                </span>
                <button
                  type="button"
                  onClick={handleAddPriceItem}
                  className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  新增明细行
                </button>
              </div>
              {/* 手机与平板竖屏（<1024px）：堆叠式报价行项编辑卡（彻底消灭 768px 8列表单压扁） */}
              <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white lg:hidden">
                {priceItems.map((it, idx) => {
                  const lineTotal = it.isGift ? 0 : (Number(it.qty) || 0) * (Number(it.unitPrice) || 0);
                  return (
                    <div key={it.id} className="space-y-2.5 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#EEF3FF] font-mono text-[10.5px] font-bold text-[#1D46B8]">
                            {idx + 1}
                          </span>
                          <span className="font-semibold tabular-nums text-slate-800">
                            ¥{lineTotal.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleUpdatePriceItem(it.id, { isStrategic: !it.isStrategic })}
                            className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition ${
                              it.isStrategic
                                ? 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]'
                                : 'bg-slate-100 text-slate-400'
                            }`}
                          >
                            战略
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdatePriceItem(it.id, { isGift: !it.isGift })}
                            className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition ${
                              it.isGift
                                ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                : 'bg-slate-100 text-slate-400'
                            }`}
                          >
                            赠送
                          </button>
                          {priceItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPriceItems((prev) => prev.filter((row) => row.id !== it.id))
                              }
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                              title="移除该行"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div>
                          <label className="mb-0.5 block text-[10.5px] text-slate-500">原厂品牌</label>
                          <select
                            value={it.brand}
                            onChange={(e) => handleUpdatePriceItem(it.id, { brand: e.target.value })}
                            className="oa-input h-8 py-0 px-2 text-xs leading-normal"
                          >
                            {Array.from(new Set([it.brand, ...PRICE_BRAND_OPTIONS].filter(Boolean))).map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10.5px] text-slate-500">税率</label>
                          <select
                            value={it.taxRate ?? 13}
                            onChange={(e) => handleUpdatePriceItem(it.id, { taxRate: Number(e.target.value) })}
                            className="oa-input h-8 py-0 px-2 text-left text-xs leading-normal tabular-nums"
                          >
                            <option value={13}>13%</option>
                            <option value={9}>9%</option>
                            <option value={6}>6%</option>
                            <option value={0}>0%</option>
                          </select>
                        </div>
                        <div className="col-span-2">
                          <label className="mb-0.5 block text-[10.5px] text-slate-500">产品名称</label>
                          <input
                            value={it.productName}
                            onChange={(e) => handleUpdatePriceItem(it.id, { productName: e.target.value })}
                            placeholder="产品名称"
                            className="oa-input h-8 px-2.5 py-0 text-xs"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-2">
                          <label className="mb-0.5 block text-[10.5px] text-slate-500">型号</label>
                          <input
                            value={it.model}
                            onChange={(e) => handleUpdatePriceItem(it.id, { model: e.target.value })}
                            placeholder="规格型号"
                            className="oa-input h-8 px-2.5 py-0 text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10.5px] text-slate-500">数量</label>
                          <input
                            type="number"
                            min={1}
                            value={it.qty}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, {
                                qty: Math.max(1, Math.round(Number(e.target.value) || 1)),
                              })
                            }
                            className="oa-input h-8 px-2 py-0 text-right text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="mb-0.5 block text-[10.5px] text-slate-500">目录单价 (元)</label>
                          <input
                            type="number"
                            min={0}
                            value={it.listPrice ?? 0}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, {
                                listPrice: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="oa-input h-8 px-2 py-0 text-right text-xs tabular-nums"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-0.5 block text-[10.5px] text-slate-500">含税售单价 (元)</label>
                          <input
                            type="number"
                            min={0}
                            disabled={Boolean(it.isGift)}
                            value={it.isGift ? 0 : it.unitPrice}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, {
                                unitPrice: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="oa-input h-8 px-2 py-0 text-right text-xs tabular-nums disabled:bg-slate-100"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-0.5 block text-[10.5px] text-slate-500">含税采单价 (元)</label>
                          <input
                            type="number"
                            min={0}
                            aria-label="含税采购单价"
                            placeholder="待填写"
                            value={it.costPrice ?? ''}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, {
                                costPrice: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className="oa-input h-8 px-2 py-0 text-right text-xs tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto rounded-xl border border-[#E2E8F0] lg:block">
                <table className="oa-table w-full min-w-[720px] text-[11.5px]">
                  <thead>
                    <tr>
                      <th className="w-[108px] px-2.5 py-2">原厂品牌</th>
                      <th className="px-2.5 py-2">产品线 / 型号</th>
                      <th className="w-[64px] px-2 py-2 text-right">数量</th>
                      <th className="w-[96px] px-2 py-2 text-right">目录单价</th>
                      <th className="w-[96px] px-2 py-2 text-right">含税售单价</th>
                      <th className="w-[96px] px-2 py-2 text-right">含税采单价</th>
                      <th className="w-[68px] px-2 py-2 text-right">税率</th>
                      <th className="w-[92px] px-2 py-2 text-center">标记</th>
                      <th className="w-[42px] px-2 py-2 text-center" />
                    </tr>
                  </thead>
                  <tbody>
                    {priceItems.map((it) => (
                      <tr key={it.id} className="border-t border-[#EDF2F7]">
                        <td className="px-2 py-2">
                          <select
                            value={it.brand}
                            onChange={(e) => handleUpdatePriceItem(it.id, { brand: e.target.value })}
                            className="oa-input h-7 px-1.5 py-0 text-[11px]"
                          >
                            {Array.from(new Set([it.brand, ...PRICE_BRAND_OPTIONS].filter(Boolean))).map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              value={it.productName}
                              onChange={(e) =>
                                handleUpdatePriceItem(it.id, { productName: e.target.value })
                              }
                              placeholder="产品名称"
                              className="oa-input h-7 px-2 py-0 text-[11px]"
                            />
                            <input
                              value={it.model}
                              onChange={(e) => handleUpdatePriceItem(it.id, { model: e.target.value })}
                              placeholder="型号"
                              className="oa-input h-7 px-2 py-0 text-[11px]"
                            />
                          </div>
                        </td>
                        <td className="px-1.5 py-2">
                          <input
                            type="number"
                            min={1}
                            value={it.qty}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, {
                                qty: Math.max(1, Math.round(Number(e.target.value) || 1)),
                              })
                            }
                            className="oa-input h-7 px-1.5 py-0 text-right text-[11px] tabular-nums"
                          />
                        </td>
                        <td className="px-1.5 py-2">
                          <input
                            type="number"
                            min={0}
                            value={it.listPrice ?? 0}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, {
                                listPrice: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="oa-input h-7 px-1.5 py-0 text-right text-[11px] tabular-nums"
                          />
                        </td>
                        <td className="px-1.5 py-2">
                          <input
                            type="number"
                            min={0}
                            disabled={Boolean(it.isGift)}
                            value={it.isGift ? 0 : it.unitPrice}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, {
                                unitPrice: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="oa-input h-7 px-1.5 py-0 text-right text-[11px] tabular-nums disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-1.5 py-2">
                          <input
                            type="number"
                            min={0}
                            aria-label="含税采购单价"
                            placeholder="待填写"
                            value={it.costPrice ?? ''}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, {
                                costPrice: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                            className="oa-input h-7 px-1.5 py-0 text-right text-[11px] tabular-nums"
                          />
                        </td>
                        <td className="px-1.5 py-2">
                          <select
                            value={it.taxRate ?? 13}
                            onChange={(e) =>
                              handleUpdatePriceItem(it.id, { taxRate: Number(e.target.value) })
                            }
                            className="oa-input h-7 px-1 py-0 text-right text-[11px] tabular-nums"
                          >
                            <option value={13}>13%</option>
                            <option value={9}>9%</option>
                            <option value={6}>6%</option>
                            <option value={0}>0%</option>
                          </select>
                        </td>
                        <td className="px-1.5 py-2 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdatePriceItem(it.id, { isStrategic: !it.isStrategic })
                              }
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                it.isStrategic
                                  ? 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]'
                                  : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              战略
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdatePriceItem(it.id, { isGift: !it.isGift })}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                                it.isGift
                                  ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                  : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              赠送
                            </button>
                          </div>
                        </td>
                        <td className="px-1.5 py-2 text-center">
                          {priceItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setPriceItems((prev) => prev.filter((row) => row.id !== it.id))
                              }
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                              title="移除该行"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <fieldset disabled={priceCreateSubmitting} className="space-y-2">
              <button type="button" className="oa-btn-ghost h-7 text-xs"
                onClick={() => setPayments(rows => [...rows, {
                  id: 'payment-' + Date.now(), supplierName: '', brandLine: '', supplierPhone: '', supplierContact: '',
                  paymentCycle: '', purchaseAmount: Number.NaN, purchaseDiscountRate: Number.NaN,
                  isSpecialPurchase: false,
                }])}>
                <Plus className="h-3.5 w-3.5" />添加采购付款明细
              </button>
              {payments.map((row, pIdx) => (
                <div key={row.id} className="space-y-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD]/65 p-3 sm:rounded-none sm:border-0 sm:border-t sm:border-[#EDF2F7] sm:bg-transparent sm:p-0 sm:pt-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 sm:hidden">
                    <span>采购付款 #{pIdx + 1}</span>
                    <button
                      type="button"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                      aria-label="移除采购付款明细"
                      onClick={() => setPayments(rows => rows.filter(item => item.id !== row.id))}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-4">
                    <input className="oa-input h-9 sm:h-8" placeholder="供应商" aria-label="供应商" value={row.supplierName}
                      onChange={e => updatePayment(row.id, { supplierName: e.target.value })} />
                    <input className="oa-input h-9 sm:h-8" placeholder="品牌线" aria-label="品牌线" value={row.brandLine}
                      onChange={e => updatePayment(row.id, { brandLine: e.target.value })} />
                    <input className="oa-input h-9 tabular-nums sm:h-8" type="number" min={0} step="0.01" placeholder="采购金额（元）" aria-label="采购金额"
                      value={Number.isFinite(row.purchaseAmount) ? row.purchaseAmount : ''}
                      onChange={e => updatePayment(row.id, { purchaseAmount: e.target.valueAsNumber })} />
                    <input className="oa-input h-9 tabular-nums sm:h-8" type="number" min={0} max={100} step="0.01" placeholder="采购折扣（%）" aria-label="采购折扣"
                      value={Number.isFinite(row.purchaseDiscountRate) ? row.purchaseDiscountRate : ''}
                      onChange={e => updatePayment(row.id, { purchaseDiscountRate: e.target.valueAsNumber })} />
                    <input className="oa-input h-9 sm:h-8" placeholder="付款账期" aria-label="付款账期" value={row.paymentCycle}
                      onChange={e => updatePayment(row.id, { paymentCycle: e.target.value })} />
                    <input className="oa-input h-9 sm:h-8" placeholder="原厂批复编号" aria-label="原厂批复编号" value={row.vendorApprovalNo ?? ''}
                      onChange={e => updatePayment(row.id, { vendorApprovalNo: e.target.value })} />
                    <label className="flex min-h-[34px] items-center gap-2 sm:min-h-0">
                      <input type="checkbox" checked={row.isSpecialPurchase}
                        onChange={e => updatePayment(row.id, { isSpecialPurchase: e.target.checked })} />特价采购
                    </label>
                    {API_MODE === 'remote' && hasPermission('field:unmaskAmount') && (
                      <div className="flex min-w-0 items-center gap-2 sm:order-last sm:col-span-2 md:col-span-4">
                        {row.scan && <label className="text-xs text-slate-600">有效至 <input type="date" className="oa-input h-8 tabular-nums"
                          value={row.validUntil || ''} onChange={e => updatePayment(row.id, { validUntil: e.target.value })} /></label>}
                        <PriceVoucherInput
                          file={row.scan}
                          disabled={priceCreateSubmitting}
                          onChange={scan => updatePayment(row.id, { scan })}
                          onError={setPriceCreateError}
                        />
                      </div>
                    )}
                    <button type="button" className="oa-btn-ghost hidden justify-self-end sm:inline-flex" aria-label="移除采购付款明细"
                      onClick={() => setPayments(rows => rows.filter(item => item.id !== row.id))}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </fieldset>
            <QuoteTerms value={terms} onChange={setTerms} />
            <div>
              <label className="mb-1.5 block font-semibold text-slate-700">申请说明</label>
              <textarea
                rows={2}
                value={priceApplyReason}
                onChange={(e) => setPriceApplyReason(e.target.value)}
                placeholder="填写特价背景、竞争态势或付款条款说明（选填）"
                className="oa-input text-xs"
              />
            </div>
          </div>
        </Modal>
      )}
    </PageShell>
  );
};
