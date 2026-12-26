import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  BellRing,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  FileCheck2,
  FileSignature,
  MapPin,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer, DrawerKvGrid, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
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
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { HubRow } from '@/types/oa';

const CONTRACT_STAGE_NODES = [
  { key: '待审批', label: '待审批', pct: 10 },
  { key: '待采购', label: '待采购', pct: 30 },
  { key: '待入库', label: '待入库', pct: 50 },
  { key: '待出库', label: '待出库', pct: 70 },
  { key: '待交付', label: '待交付', pct: 90 },
  { key: '待核销', label: '待核销', pct: 95 },
  { key: '已完成', label: '已完成', pct: 100 },
] as const;

type ContractSubTab =
  | 'main'
  | 'price'
  | 'payment'
  | 'purchase'
  | 'inbound'
  | 'outbound'
  | 'invoice'
  | 'return'
  | 'files';

const DETAIL_TABS: { id: ContractSubTab; label: string }[] = [
  { id: 'main', label: '主信息' },
  { id: 'price', label: '价格审批' },
  { id: 'payment', label: '收款/核销' },
  { id: 'purchase', label: '采购订单' },
  { id: 'inbound', label: '入库单' },
  { id: 'outbound', label: '出库单' },
  { id: 'invoice', label: '开票信息' },
  { id: 'return', label: '销售退还' },
  { id: 'files', label: '附件与变更' },
];

export const SalesContractBoardPage: React.FC = () => {
  const {
    getVisibleHubRows,
    openStartWorkflow,
    updateHubRow,
    recordContractPayment,
    addContractExecRecord,
    syncContractToErp,
    hasPermission,
    pushToast,
  } = useOAStore();

  const contracts = getVisibleHubRows('salesContracts');
  const purchases = getVisibleHubRows('purchaseContracts');

  const [topTab, setTopTab] = useState<'总览' | '账期合同' | '7天临期/超期预警'>('总览');
  const [stageNodeFilter, setStageNodeFilter] = useState<string>('全部');
  const [bizFilter, setBizFilter] = useState<'全部' | '自产' | '过单'>('全部');
  const [erpFilter, setErpFilter] = useState<'全部' | '已同步' | '待同步'>('全部');
  const [showFinanceSummary, setShowFinanceSummary] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<ContractSubTab>('main');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [payAmount, setPayAmount] = useState('');
  const [payRemark, setPayRemark] = useState('');
  const [execSnInput, setExecSnInput] = useState('');
  const [execAmountInput, setExecAmountInput] = useState('');
  const [execRemarkInput, setExecRemarkInput] = useState('');
  const [addressDraft, setAddressDraft] = useState('');

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = contracts.filter((row) => {
      if (topTab !== '总览' && row.subGroup !== topTab) return false;
      const node = row.contractStageNode || (row.status === '已完成' ? '已完成' : '待采购');
      if (stageNodeFilter !== '全部' && node !== stageNodeFilter) return false;
      if (bizFilter !== '全部' && (row.businessType || '自产') !== bizFilter) return false;
      if (erpFilter === '已同步' && !(row.erpSynced && row.financeSynced)) return false;
      if (erpFilter === '待同步' && row.erpSynced && row.financeSynced) return false;
      if (kw) {
        return (
          row.title.toLowerCase().includes(kw) ||
          row.customer.toLowerCase().includes(kw) ||
          row.code.toLowerCase().includes(kw) ||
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
        return dir === 'asc' ? (Number(av) || 0) - (Number(bv) || 0) : (Number(bv) || 0) - (Number(av) || 0);
      }
      return dir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN')
        : String(bv ?? '').localeCompare(String(av ?? ''), 'zh-CN');
    });
  }, [contracts, topTab, stageNodeFilter, bizFilter, erpFilter, keyword, sortState]);

  const metrics = useMemo(() => {
    const totalSales = filtered.reduce((s, r) => s + (r.amount || 0), 0);
    const totalPurchase = filtered.reduce(
      (s, r) => s + (r.purchaseAmount ?? Math.round((r.amount || 0) * 0.72)),
      0
    );
    const totalReceived = filtered.reduce((s, r) => s + (r.receivedAmount || 0), 0);
    const unreceived = Math.max(0, totalSales - totalReceived);
    const collectionRate = totalSales > 0 ? Math.round((totalReceived / totalSales) * 100) : 0;
    const syncedCount = filtered.filter((r) => r.erpSynced && r.financeSynced).length;
    return { totalSales, totalPurchase, totalReceived, unreceived, collectionRate, syncedCount };
  }, [filtered]);

  const structStats = useMemo(() => {
    const total = Math.max(1, filtered.length);
    const invoicedTotal = filtered.reduce((s, r) => s + (r.invoiceAmount || 0), 0);
    const selfCnt = filtered.filter((r) => (r.businessType || '自产') === '自产').length;
    const creditCnt = filtered.filter((r) => r.subGroup === '账期合同' || r.subGroup === '7天临期/超期预警').length;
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
  }, [contracts]);

  const activeContract = useMemo(
    () => contracts.find((c) => c.id === activeId) || null,
    [contracts, activeId]
  );

  const advanceContractNode = (row: HubRow) => {
    const curNode = row.contractStageNode || '待审批';
    const idx = CONTRACT_STAGE_NODES.findIndex((n) => n.key === curNode);
    if (idx < 0 || idx >= CONTRACT_STAGE_NODES.length - 1) return;
    const next = CONTRACT_STAGE_NODES[idx + 1];
    updateHubRow('salesContracts', row.id, {
      contractStageNode: next.key,
      progress: next.pct,
      status: next.key === '已完成' ? '已完成' : '进行中',
    });
    pushToast(`${row.code} 订单执行节点已推进至「${next.label}」`, 'success');
  };

  const launchContractWorkflow = (templateCode: string, row?: HubRow) => {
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

  const activeReceived = activeContract?.receivedAmount || 0;
  const activeRemaining = activeContract ? Math.max(0, (activeContract.amount || 0) - activeReceived) : 0;
  const activeNodeIdx = activeContract
    ? CONTRACT_STAGE_NODES.findIndex((n) => n.key === (activeContract.contractStageNode || '待审批'))
    : 0;
  const linkedPurchase = activeContract
    ? purchases.find(
        (p) =>
          (activeContract.linkedPurchaseCode && p.code === activeContract.linkedPurchaseCode) ||
          p.linkedContractCode === activeContract.code
      ) || null
    : null;

  return (
    <PageShell>
      {/* 顶部 4 栏资金与 ERP 同步概览带 */}
      <MetricBand cols={4}>
        <MetricTile
          label="销售合同总额"
          value={`¥${(metrics.totalSales / 10000).toFixed(1)}`}
          unit={`万 · ${filtered.length} 份`}
          icon={<FileSignature className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="关联采购成本 / 预估毛利"
          value={`¥${(metrics.totalPurchase / 10000).toFixed(1)}`}
          unit={`万 · 毛利 ¥${((metrics.totalSales - metrics.totalPurchase) / 10000).toFixed(1)}万`}
          icon={<ShoppingCart className="h-3.5 w-3.5" />}
          tone="amber"
        />
        <MetricTile
          label="已核销回款 / 待收尾款"
          value={`¥${(metrics.totalReceived / 10000).toFixed(1)}`}
          unit={`万 · 待收 ¥${(metrics.unreceived / 10000).toFixed(1)}万`}
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={metrics.collectionRate}
        />
        <MetricTile
          label="ERP / 财务双系统同步"
          value={`${metrics.syncedCount}/${filtered.length}`}
          unit="双向实时接口"
          icon={<RefreshCw className="h-3.5 w-3.5" />}
          tone="brand"
        />
      </MetricBand>

      {/* 订单执行 7 节点可视化进度看板（点击任意节点直滤下方合同） */}
      <div className="px-6 pt-3">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <TrendingUp className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>订单履约执行流水线（点击节点筛选）</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowFinanceSummary((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-[#F3F6FA] px-2.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-[#EEF3FF] hover:text-[#2356D8]"
              >
                <span>{showFinanceSummary ? '收起五维资金与结构图' : '展开五维资金与结构图'}</span>
                <ChevronDown className={`h-3 w-3 transition-transform ${showFinanceSummary ? 'rotate-180' : ''}`} />
              </button>
              {stageNodeFilter !== '全部' && (
                <button
                  type="button"
                  onClick={() => setStageNodeFilter('全部')}
                  className="text-[11px] font-medium text-[#2356D8] hover:underline"
                >
                  清除节点筛选（{stageNodeFilter}）
                </button>
              )}
            </div>
          </div>
          {showFinanceSummary && (
            <div className="mb-3 grid grid-cols-1 gap-3 rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] p-3 text-xs lg:grid-cols-12">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 lg:col-span-7">
                {[
                  { label: '签约总额', val: `¥${(metrics.totalSales / 10000).toFixed(1)}万`, cls: 'text-slate-900' },
                  { label: '累计已收', val: `¥${(metrics.totalReceived / 10000).toFixed(1)}万`, cls: 'text-[#0F8A5F]' },
                  { label: '未收尾款', val: `¥${(metrics.unreceived / 10000).toFixed(1)}万`, cls: 'text-[#DC2626]' },
                  { label: '累计已开票', val: `¥${(structStats.invoicedTotal / 10000).toFixed(1)}万`, cls: 'text-[#2356D8]' },
                  { label: '待开票额', val: `¥${(structStats.unInvoicedTotal / 10000).toFixed(1)}万`, cls: 'text-[#B45309]' },
                ].map((item) => (
                  <div key={item.label} className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2">
                    <div className="text-[10.5px] text-slate-400">{item.label}</div>
                    <div className={`mt-0.5 font-bold tabular-nums ${item.cls}`}>{item.val}</div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:col-span-5">
                <div className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2">
                  <div className="mb-1 text-[10.5px] font-medium text-slate-500">自产 vs 过单</div>
                  <CategoryBar height={7} segments={[{ label: '自产', value: structStats.selfPct, displayValue: `${structStats.selfPct}%`, color: '#2356D8' }, { label: '过单', value: structStats.passPct, displayValue: `${structStats.passPct}%`, color: '#4338CA' }]} />
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2">
                  <div className="mb-1 text-[10.5px] font-medium text-slate-500">账期 vs 常规</div>
                  <CategoryBar height={7} segments={[{ label: '账期', value: structStats.creditPct, displayValue: `${structStats.creditPct}%`, color: '#D97706' }, { label: '现结', value: structStats.normalPayPct, displayValue: `${structStats.normalPayPct}%`, color: '#0F8A5F' }]} />
                </div>
                <div className="rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-2">
                  <div className="mb-1 text-[10.5px] font-medium text-slate-500">服务交付归属</div>
                  <CategoryBar height={7} segments={[{ label: '我司', value: structStats.ourSvcPct, displayValue: `${structStats.ourSvcPct}%`, color: '#0E7490' }, { label: '原厂/三方', value: structStats.otherSvcPct, displayValue: `${structStats.otherSvcPct}%`, color: '#64748B' }]} />
                </div>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {CONTRACT_STAGE_NODES.map((node, i) => {
              const st = stageCounts[node.key] || { count: 0, amount: 0 };
              const active = stageNodeFilter === node.key;
              return (
                <button
                  key={node.key}
                  type="button"
                  onClick={() => setStageNodeFilter((cur) => (cur === node.key ? '全部' : node.key))}
                  className={`group relative rounded-lg border px-3 py-2 text-left transition ${
                    active
                      ? 'border-[#2356D8] bg-[#EEF3FF] ring-2 ring-[#2356D8]/20'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#C7D8FE] hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={active ? 'font-bold text-[#1D46B8]' : 'font-semibold text-slate-700'}>
                      {i + 1}. {node.label}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{node.pct}%</span>
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between tabular-nums">
                    <span className={`text-base font-bold ${active ? 'text-[#2356D8]' : 'text-slate-900'}`}>
                      {st.count}
                      <span className="ml-0.5 text-[10px] font-normal text-slate-400">单</span>
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      ¥{(st.amount / 10000).toFixed(0)}万
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 单行工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedTabs
          layoutId="sc-top-tabs"
          value={topTab}
          onChange={(v) => setTopTab(v as typeof topTab)}
          options={[
            { value: '总览', label: '全部合同' },
            { value: '账期合同', label: '账期合同' },
            { value: '7天临期/超期预警', label: '7天临期/超期预警' },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={bizFilter}
            onChange={(e) => setBizFilter(e.target.value as typeof bizFilter)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            <option value="全部">全部业务性质</option>
            <option value="自产">自产项目</option>
            <option value="过单">过单项目</option>
          </select>
          <select
            value={erpFilter}
            onChange={(e) => setErpFilter(e.target.value as typeof erpFilter)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            <option value="全部">ERP 全部状态</option>
            <option value="已同步">ERP 已同步</option>
            <option value="待同步">ERP 待同步</option>
          </select>
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索合同号、采购单号、客户..."
            widthClass="w-52"
          />
          <button
            type="button"
            onClick={() => launchContractWorkflow('wf_sales_contract')}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新增销售合同
          </button>
        </div>
      </FilterToolbar>

      {/* 合同执行总览表（1366px 全列零裁切） */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-[860px] text-xs">
            <thead>
              <tr>
                <SortableTh
                  label="销售合同与采购单号"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-4 pr-2"
                />
                <th className="px-2.5 py-2.5">客户与负责人</th>
                <SortableTh
                  label="销售 / 采购"
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className="px-2.5"
                />
                <SortableTh
                  label="执行节点"
                  sortKey="progress"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-2.5"
                />
                <th className="whitespace-nowrap px-2.5 py-2.5">回款进度</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">ERP/财务</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={7}
                  title="暂无符合条件的销售合同"
                  onReset={() => {
                    setTopTab('总览');
                    setStageNodeFilter('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filtered.map((row) => {
                  const recPct = row.amount
                    ? Math.round(((row.receivedAmount || 0) / row.amount) * 100)
                    : 0;
                  const node = row.contractStageNode || '待采购';
                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setActiveId(row.id);
                        setDetailTab('main');
                        setPayAmount('');
                        setPayRemark('');
                      }}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[235px] pl-4 pr-2 py-2.5">
                        <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]" title={row.title}>
                          {row.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          {row.linkedPurchaseCode && (
                            <span className="whitespace-nowrap rounded bg-[#F1F5F9] px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                              采 {row.linkedPurchaseCode.slice(-4)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[185px] px-2.5 py-2.5 text-slate-700">
                        <div className="truncate font-medium" title={row.customer}>
                          {row.customer}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <AvatarChip name={row.owner} showName size="sm" />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        <AmountCell value={Number(((row.amount || 0) / 10000).toFixed(1))} unit="万" decimals={1} />
                        <div className="mt-0.5 text-[10.5px] tabular-nums text-slate-400">
                          采 ¥{((row.purchaseAmount ?? Math.round((row.amount || 0) * 0.72)) / 10000).toFixed(1)}万
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]">
                            {node}
                          </span>
                          <ProgressBar value={row.progress || 10} widthClass="w-10" />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        <div className="font-semibold tabular-nums text-slate-800">
                          ¥{((row.receivedAmount || 0) / 10000).toFixed(1)}万
                          <span className="ml-1 text-[10.5px] font-normal text-slate-400">{recPct}%</span>
                        </div>
                        <div className="mt-1">
                          <ProgressBar
                            value={recPct}
                            showLabel={false}
                            widthClass="w-16"
                            tone={recPct >= 100 ? 'emerald' : recPct >= 50 ? 'brand' : 'amber'}
                          />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5" onClick={(e) => e.stopPropagation()}>
                        {row.erpSynced && row.financeSynced ? (
                          <span
                            title="ERP 与财务系统已双向同步"
                            className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            已同步
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => syncContractToErp(row.id, 'salesContracts')}
                            className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-amber-200 hover:bg-amber-100"
                          >
                            <RefreshCw className="h-3 w-3" />
                            同步ERP
                          </button>
                        )}
                      </td>
                      <td
                        className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveId(row.id);
                              setPreviewOpen(true);
                            }}
                            className="rounded-full px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-[#EDF2F7] hover:text-[#2356D8]"
                            title="制式合同预览与电子盖章"
                          >
                            制式
                          </button>
                          <ActionPill
                            onClick={() => {
                              setActiveId(row.id);
                              setDetailTab('main');
                            }}
                          >
                            履约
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
            { label: '回款率', value: `${metrics.collectionRate}%`, tone: 'emerald' },
          ]}
        />
      </DataTableCard>

      {/* 销售合同 9 联全周期履约详情抽屉 */}
      <Drawer
        open={Boolean(activeContract)}
        onClose={() => setActiveId(null)}
        title={activeContract?.title || ''}
        subtitle={activeContract ? `${activeContract.code} · ${activeContract.customer}` : ''}
        badge={
          activeContract ? <StatusBadge value={activeContract.contractStageNode || '待采购'} /> : undefined
        }
        tone={activeContract?.contractStageNode === '已完成' ? 'emerald' : 'brand'}
        widthClass="max-w-4xl"
        headerExtra={
          activeContract ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
              >
                <FileCheck2 className="h-3.5 w-3.5 text-[#2356D8]" />
                制式合同/盖章
              </button>
              <button
                type="button"
                onClick={() => syncContractToErp(activeContract.id, 'salesContracts')}
                className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
              >
                <RefreshCw className="h-3.5 w-3.5 text-[#0F8A5F]" />
                {activeContract.erpSynced ? '重推 ERP/财务' : '同步 ERP/财务'}
              </button>
            </div>
          ) : null
        }
        footer={
          activeContract ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => launchContractWorkflow('wf_purchase_contract', activeContract)}
                  className="oa-btn-ghost text-xs"
                >
                  <ShoppingCart className="h-3.5 w-3.5" />
                  一键下发采购
                </button>
                <button
                  type="button"
                  onClick={() =>
                    pushToast(
                      `已向销售 ${activeContract.owner} 与财务发出 ${activeContract.code} 收款核销自动催办`,
                      'info'
                    )
                  }
                  className="oa-btn-ghost text-xs"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  催收款推送
                </button>
              </div>
              <div className="flex items-center gap-2">
                {activeNodeIdx >= 0 && activeNodeIdx < CONTRACT_STAGE_NODES.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => advanceContractNode(activeContract)}
                    className="oa-btn-brand text-xs"
                  >
                    <span>推进至「{CONTRACT_STAGE_NODES[activeNodeIdx + 1].label}」</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F8A5F]">
                    <CheckCircle2 className="h-4 w-4" />
                    合同履约全流程已完成
                  </span>
                )}
              </div>
            </div>
          ) : null
        }
      >
        {activeContract && (() => {
          const recPct = activeContract.amount
            ? Math.min(100, Math.round((activeReceived / activeContract.amount) * 100))
            : 0;
          return (
            <div className="space-y-4 text-xs">
              {/* 顶部合同回款与履约总览卡 */}
              <DrawerSection>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                    <RingGauge
                      value={recPct}
                      size={66}
                      strokeWidth={6}
                      color={recPct >= 100 ? '#0F8A5F' : '#2356D8'}
                      subLabel="回款"
                    />
                    <div>
                      <div className="text-[11px] font-medium text-slate-400">合同含税总额</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                        ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            activeContract.erpSynced
                              ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200/80'
                              : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200/80'
                          }`}
                        >
                          {activeContract.erpSynced ? 'ERP/财务已同步' : '待同步 ERP'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <DrawerKvGrid
                    cols={4}
                    className="flex-1"
                    items={[
                      {
                        label: '已核销回款',
                        value: (
                          <span className="tabular-nums text-[#0F8A5F]">
                            ¥{activeReceived.toLocaleString('zh-CN')}
                          </span>
                        ),
                      },
                      {
                        label: '剩余应收尾款',
                        value: (
                          <span
                            className={`tabular-nums ${
                              activeRemaining > 0 ? 'text-[#DC2626]' : 'text-slate-400'
                            }`}
                          >
                            ¥{activeRemaining.toLocaleString('zh-CN')}
                          </span>
                        ),
                      },
                      {
                        label: '销售负责人',
                        value: <AvatarChip name={activeContract.owner} size="sm" />,
                      },
                      {
                        label: '综合履约进度',
                        value: (
                          <span className="tabular-nums text-[#2356D8]">
                            {activeContract.progress || 10}% · {activeContract.brand || '综合集成'}
                          </span>
                        ),
                      },
                    ]}
                  />
                </div>
              </DrawerSection>

              {/* 贯通式 7 节点合同履约进度轨 */}
              <DrawerStepRail
                steps={CONTRACT_STAGE_NODES.map((n) => ({
                  key: n.key,
                  label: n.label,
                  subLabel: `${n.pct}%`,
                }))}
                currentIndex={Math.max(0, activeNodeIdx)}
                completedAll={activeContract.contractStageNode === '已完成'}
              />

              {/* 6 项履约动作“已做 vs 未做”可视化清单（含未完成项一键催办） */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  { label: '下发采购', done: Boolean(activeContract.linkedPurchaseCode) || activeNodeIdx >= 2, owner: '采购商务' },
                  { label: '到货入库', done: activeNodeIdx >= 3 || (activeContract.contractExecRecords || []).some((r) => r.kind === 'inbound'), owner: '仓储物流' },
                  { label: '扫码出库', done: activeNodeIdx >= 4 || (activeContract.contractExecRecords || []).some((r) => r.kind === 'outbound'), owner: '仓储物流' },
                  { label: '交付签收', done: activeNodeIdx >= 5, owner: '售后交付' },
                  { label: '专票开具', done: (activeContract.invoiceAmount || 0) >= (activeContract.amount || 1) * 0.9, owner: '财务开票' },
                  { label: '尾款核销', done: activeRemaining === 0, owner: activeContract.owner },
                ].map((act) => (
                  <div
                    key={act.label}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-2 text-[11px] ${
                      act.done
                        ? 'border-emerald-200/80 bg-emerald-50/45 text-[#0F8A5F]'
                        : 'border-[#E2E8F0] bg-[#FAFBFD] text-slate-600'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 font-semibold">
                      {act.done ? <Check className="h-3 w-3" /> : <Circle className="h-3 w-3 text-slate-300" />}
                      {act.label}
                    </span>
                    {!act.done && (
                      <button
                        type="button"
                        onClick={() => pushToast(`已向 ${act.owner} 推送 ${activeContract.code}「${act.label}」企微催办`, 'info')}
                        className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#2356D8] ring-1 ring-[#C7D8FE] hover:bg-[#EEF3FF]"
                      >
                        催办
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* 9 联业务协同主卡片 */}
              <DrawerSection noPadding>
                <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5">
                  {DETAIL_TABS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        detailTab === t.id
                          ? 'bg-[#2356D8] text-white shadow-sm'
                          : 'bg-white text-slate-600 ring-1 ring-[#E2E8F0] hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="p-4">
                  {detailTab === 'main' && (
                    <DrawerKvGrid
                      cols={3}
                      items={[
                        {
                          label: '合同编号',
                          value: (
                            <CodeChip
                              value={activeContract.code}
                              onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                            />
                          ),
                        },
                        { label: '关联采购单号', value: activeContract.linkedPurchaseCode || '待下发' },
                        { label: '客户名称', value: activeContract.customer },
                        { label: '销售负责人', value: activeContract.owner },
                        { label: '签约日期', value: <span className="tabular-nums">{activeContract.date}</span> },
                        {
                          label: '主品牌',
                          value: <StatusBadge value={activeContract.brand || '综合集成'} />,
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
                          label: '已核销回款',
                          value: (
                            <span className="tabular-nums text-[#0F8A5F]">
                              ¥{activeReceived.toLocaleString('zh-CN')}
                            </span>
                          ),
                        },
                        {
                          label: 'ERP/财务接口',
                          value: activeContract.erpSynced ? '双向已同步' : '待同步',
                        },
                      ]}
                    />
                  )}

                  {detailTab === 'price' && (
                    <PriceApprovalDecisionPanel
                      docNo={`JGSP-${activeContract.code.slice(-6)}`}
                      customerName={activeContract.customer}
                      projectName={activeContract.title}
                      salesAmount={activeContract.amount || 1000000}
                      purchaseAmount={activeContract.purchaseAmount}
                      marginRate={activeContract.marginRate ?? 26.5}
                      compact
                    />
                  )}

                  {detailTab === 'payment' && (
                    <div className="space-y-3 rounded-xl border border-[#C7D8FE]/90 bg-[#EEF3FF]/45 p-4">
                      <div className="grid grid-cols-3 gap-3">
                        <div className="rounded-lg border border-[#E2E8F0] bg-white p-3">
                          <div className="text-[11px] text-slate-400">合同含税总额</div>
                          <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                            ¥{(activeContract.amount || 0).toLocaleString('zh-CN')}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#E2E8F0] bg-white p-3">
                          <div className="text-[11px] text-slate-400">已核销回款</div>
                          <div className="mt-0.5 text-base font-bold tabular-nums text-[#0F8A5F]">
                            ¥{activeReceived.toLocaleString('zh-CN')}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#E2E8F0] bg-white p-3">
                          <div className="text-[11px] text-slate-400">剩余应收尾款</div>
                          <div className="mt-0.5 text-base font-bold tabular-nums text-[#DC2626]">
                            ¥{activeRemaining.toLocaleString('zh-CN')}
                          </div>
                        </div>
                      </div>

                      {activeRemaining > 0 ? (
                        <div className="rounded-lg border border-[#DCE3EE] bg-white p-3.5">
                          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                              <Banknote className="h-4 w-4 text-[#0F8A5F]" />
                              登记对公回款核销（实时回写应收与财务凭证）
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
                                className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8]"
                              >
                                30% 节点款
                              </button>
                              <button
                                type="button"
                                onClick={() => setPayAmount(String(activeRemaining))}
                                className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F]"
                              >
                                全额结清
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                            <input
                              type="number"
                              value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)}
                              placeholder={`最高可核销 ¥${activeRemaining.toLocaleString('zh-CN')}`}
                              className="oa-input h-8 py-1 tabular-nums sm:col-span-5"
                            />
                            <input
                              value={payRemark}
                              onChange={(e) => setPayRemark(e.target.value)}
                              placeholder="银行回单流水号 / 备注"
                              className="oa-input h-8 py-1 sm:col-span-4"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const ok = recordContractPayment(
                                  activeContract.id,
                                  Number(payAmount),
                                  payRemark
                                );
                                if (ok) {
                                  setPayAmount('');
                                  setPayRemark('');
                                }
                              }}
                              className="oa-btn-brand h-8 justify-center sm:col-span-3"
                            >
                              核销入账
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3.5 py-2.5 font-medium text-[#0F8A5F]">
                          <CheckCircle2 className="h-4 w-4" />
                          该合同已完成 100% 收款核销并生成财务凭证。
                        </div>
                      )}
                    </div>
                  )}

                  {detailTab === 'purchase' &&
                    (linkedPurchase ? (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between border-b border-[#EDF2F7] pb-3">
                          <div>
                            <div className="font-semibold text-slate-900">{linkedPurchase.title}</div>
                            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                              采购单号：{linkedPurchase.code} · 供应商：{linkedPurchase.customer}
                            </div>
                          </div>
                          <StatusBadge value={linkedPurchase.status} />
                        </div>
                        <DrawerKvGrid
                          cols={3}
                          items={[
                            {
                              label: '采购含税额',
                              value: (
                                <span className="tabular-nums">
                                  ¥{(linkedPurchase.amount || 0).toLocaleString('zh-CN')}
                                </span>
                              ),
                            },
                            { label: '采购负责人', value: linkedPurchase.owner },
                            { label: '交期说明', value: linkedPurchase.extra || '按合约排期交付' },
                          ]}
                        />
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#FAFBFD] px-4 py-6 text-center text-slate-500">
                        尚未下发关联采购订单，可点击底栏「一键下发采购」自动发起采销协同。
                      </div>
                    ))}

                  {(detailTab === 'inbound' || detailTab === 'outbound') && (() => {
                    const kind = detailTab === 'inbound' ? 'inbound' : 'outbound';
                    const execList = (activeContract.contractExecRecords || []).filter((r) => r.kind === kind);
                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800">
                            {kind === 'inbound'
                              ? '采购入库单登记（录入 SN 自动回写客户资产台账）'
                              : '销售出库与物流发运单登记'}
                          </span>
                          <StatusBadge value={execList.length > 0 || activeNodeIdx >= (kind === 'inbound' ? 3 : 4) ? '已完成' : '进行中'} />
                        </div>
                        <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3 sm:grid-cols-12">
                          <input
                            value={execSnInput}
                            onChange={(e) => setExecSnInput(e.target.value)}
                            placeholder={kind === 'inbound' ? '设备 SN 码（多个逗号分隔，自动写入客户资产）' : '物流单号 / 签收 SN 批次'}
                            className="oa-input h-8 py-1 font-mono sm:col-span-5"
                          />
                          <input
                            value={execRemarkInput}
                            onChange={(e) => setExecRemarkInput(e.target.value)}
                            placeholder={kind === 'inbound' ? '入库仓库与验收备注' : '收货联系人与签收备注'}
                            className="oa-input h-8 py-1 sm:col-span-4"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const codes = execSnInput
                                .split(/[,，\s]+/)
                                .map((s) => s.trim())
                                .filter(Boolean);
                              addContractExecRecord('salesContracts', activeContract.id, {
                                kind,
                                code: `${kind === 'inbound' ? 'RK' : 'CK'}-${Date.now().toString().slice(-6)}`,
                                date: new Date().toISOString().slice(0, 10),
                                snCodes: codes.length ? codes : [`SN-${activeContract.code.slice(-4)}-${execList.length + 1}`],
                                remark:
                                  execRemarkInput.trim() ||
                                  (kind === 'inbound' ? '深圳主仓验货入库并回写客户资产' : '顺丰冷链专车发运出库'),
                              });
                              setExecSnInput('');
                              setExecRemarkInput('');
                            }}
                            className="oa-btn-brand h-8 justify-center sm:col-span-3"
                          >
                            <PackageCheck className="h-3.5 w-3.5" />
                            {kind === 'inbound' ? '登记入库单' : '登记出库单'}
                          </button>
                        </div>
                        {execList.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-[#CBD5E1] py-5 text-center text-slate-400">
                            暂无手工补录单据（当前仓库同步单号 ERP-{kind === 'inbound' ? 'IN' : 'OUT'}-{activeContract.code.slice(-6)}）
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {execList.map((r) => (
                              <div key={r.id} className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5">
                                <div className="flex items-center justify-between">
                                  <span className="font-mono font-semibold text-[#1D46B8]">{r.code}</span>
                                  <span className="text-[11px] text-slate-400">{r.date} · {r.operator}</span>
                                </div>
                                <div className="mt-1 text-slate-600">{r.remark}</div>
                                {r.snCodes && r.snCodes.length > 0 && (
                                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                                    {r.snCodes.map((sn) => (
                                      <span key={sn} className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200">
                                        SN: {sn}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {detailTab === 'invoice' && (() => {
                    const invList = (activeContract.contractExecRecords || []).filter((r) => r.kind === 'invoice');
                    const remainInv = Math.max(0, (activeContract.amount || 0) - (activeContract.invoiceAmount || 0));
                    return (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-800">
                            增值税专用发票开票记录（13% 硬件 / 6% 服务）
                          </span>
                          <span className="font-bold tabular-nums text-[#2356D8]">
                            已开票 ¥{(activeContract.invoiceAmount || 0).toLocaleString('zh-CN')} · 待开 ¥{remainInv.toLocaleString('zh-CN')}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3 sm:grid-cols-12">
                          <input
                            type="number"
                            value={execAmountInput}
                            onChange={(e) => setExecAmountInput(e.target.value)}
                            placeholder={`本次开票金额（余 ¥${remainInv.toLocaleString('zh-CN')}）`}
                            className="oa-input h-8 py-1 tabular-nums sm:col-span-4"
                          />
                          <input
                            value={execRemarkInput}
                            onChange={(e) => setExecRemarkInput(e.target.value)}
                            placeholder="发票号码 / 税率说明（13% 硬件专票）"
                            className="oa-input h-8 py-1 sm:col-span-5"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const amt = Number(execAmountInput);
                              if (!amt || amt <= 0) return;
                              addContractExecRecord('salesContracts', activeContract.id, {
                                kind: 'invoice',
                                code: `FP-${Date.now().toString().slice(-6)}`,
                                date: new Date().toISOString().slice(0, 10),
                                amount: amt,
                                remark: execRemarkInput.trim() || '增值税专用发票开具并推送电子签收',
                              });
                              setExecAmountInput('');
                              setExecRemarkInput('');
                            }}
                            className="oa-btn-brand h-8 justify-center sm:col-span-3"
                          >
                            登记销项开票
                          </button>
                        </div>
                        {invList.length > 0 && (
                          <div className="space-y-2">
                            {invList.map((r) => (
                              <div key={r.id} className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5">
                                <div>
                                  <span className="font-mono font-semibold text-[#1D46B8]">{r.code}</span>
                                  <span className="ml-2 text-slate-600">{r.remark}</span>
                                </div>
                                <span className="font-semibold tabular-nums text-[#0F8A5F]">
                                  ¥{(r.amount || 0).toLocaleString('zh-CN')} · {r.date}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {detailTab === 'return' && (() => {
                    const retList = (activeContract.contractExecRecords || []).filter((r) => r.kind === 'return');
                    return (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 gap-2 rounded-xl border border-rose-200/80 bg-rose-50/35 p-3 sm:grid-cols-12">
                          <input
                            type="number"
                            value={execAmountInput}
                            onChange={(e) => setExecAmountInput(e.target.value)}
                            placeholder="退还/红冲金额"
                            className="oa-input h-8 py-1 tabular-nums sm:col-span-4"
                          />
                          <input
                            value={execRemarkInput}
                            onChange={(e) => setExecRemarkInput(e.target.value)}
                            placeholder="退换货原因与红字发票说明"
                            className="oa-input h-8 py-1 sm:col-span-5"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              addContractExecRecord('salesContracts', activeContract.id, {
                                kind: 'return',
                                code: `RT-${Date.now().toString().slice(-6)}`,
                                date: new Date().toISOString().slice(0, 10),
                                amount: Number(execAmountInput) || 0,
                                remark: execRemarkInput.trim() || '销售退货与红字冲销登记',
                              });
                              setExecAmountInput('');
                              setExecRemarkInput('');
                            }}
                            className="oa-btn-ghost h-8 justify-center border-rose-200 text-[#BE123C] sm:col-span-3"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            登记销售退还
                          </button>
                        </div>
                        {retList.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#FAFBFD] px-4 py-5 text-center text-slate-400">
                            暂无销售退还/换货单据记录
                          </div>
                        ) : (
                          retList.map((r) => (
                            <div key={r.id} className="flex items-center justify-between rounded-lg border border-rose-200/70 bg-white px-3.5 py-2.5">
                              <div>
                                <span className="font-mono font-semibold text-[#BE123C]">{r.code}</span>
                                <span className="ml-2 text-slate-600">{r.remark}</span>
                              </div>
                              <span className="font-semibold tabular-nums text-[#BE123C]">
                                ¥{(r.amount || 0).toLocaleString('zh-CN')} · {r.date}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    );
                  })()}

                  {detailTab === 'files' && (() => {
                    const lockedAddr = !['待审批', '待采购'].includes(activeContract.contractStageNode || '待采购');
                    const canDownload = hasPermission('data:download');
                    return (
                      <div className="space-y-3">
                        {/* 采购前收货地址变更门禁 */}
                        <div className="rounded-xl border border-[#DCE3EE] bg-[#FAFBFD] p-3.5">
                          <div className="mb-2 flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                              <MapPin className="h-3.5 w-3.5 text-[#2356D8]" />
                              交付收货地址变更（仅限进入采购前可改）
                            </span>
                            <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${lockedAddr ? 'bg-rose-50 text-[#DC2626]' : 'bg-emerald-50 text-[#0F8A5F]'}`}>
                              {lockedAddr ? '已进入采购/履约 · 地址锁定' : '未下发采购 · 可变更'}
                            </span>
                          </div>
                          <div className="mb-2 text-[11px] text-slate-500">
                            当前备案地址：<strong className="text-slate-800">{activeContract.deliveryAddress || '深圳市南山区高新科技园核心数据中心机房'}</strong>
                          </div>
                          <div className="flex gap-2">
                            <input
                              value={addressDraft}
                              onChange={(e) => setAddressDraft(e.target.value)}
                              disabled={lockedAddr}
                              placeholder={lockedAddr ? '已触发上游采购，不可直接修改收货地址' : '输入变更后的新收货地址与签收人'}
                              className="oa-input h-8 flex-1 py-1 disabled:cursor-not-allowed disabled:bg-slate-100"
                            />
                            <button
                              type="button"
                              disabled={lockedAddr || !addressDraft.trim()}
                              onClick={() => {
                                addContractExecRecord('salesContracts', activeContract.id, {
                                  kind: 'address',
                                  code: `ADDR-${Date.now().toString().slice(-5)}`,
                                  date: new Date().toISOString().slice(0, 10),
                                  address: addressDraft.trim(),
                                  remark: `变更收货地址为：${addressDraft.trim()}`,
                                });
                                setAddressDraft('');
                              }}
                              className="oa-btn-brand h-8 px-3 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              保存地址变更
                            </button>
                          </div>
                        </div>

                        {[
                          {
                            name: `${activeContract.code}_双签制式电子合同.pdf`,
                            tag: '电子用印原件',
                            size: '1.8 MB',
                          },
                          {
                            name: `${activeContract.code}_设备清单与交付收货地址确认函.docx`,
                            tag: '收货地址备案',
                            size: '420 KB',
                          },
                        ].map((f) => (
                          <div
                            key={f.name}
                            className="flex items-center justify-between rounded-xl border border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 transition hover:border-[#C7D8FE] hover:bg-white"
                          >
                            <div>
                              <div className="font-semibold text-slate-800">{f.name}</div>
                              <div className="text-[11px] text-slate-400">
                                {f.tag} · {f.size}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewOpen(true)}
                                className="rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FE]"
                              >
                                在线预览
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!canDownload) {
                                    pushToast('当前账号无「附件下载」权限，仅允许在线预览', 'warning');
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
                    );
                  })()}
                </div>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>

      <StandardContractPreviewModal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        contract={activeContract}
      />
    </PageShell>
  );
};
