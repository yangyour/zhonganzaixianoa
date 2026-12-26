import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  CheckCircle2,
  FileSpreadsheet,
  PackageCheck,
  PackageMinus,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer, DrawerKvGrid, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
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
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import type { HubRow } from '@/types/oa';

const PURCHASE_STAGES = ['草稿', '审批中', '待付款', '待入库', '待开票', '已完成'] as const;

type PurchaseTab = 'main' | 'payment' | 'invoice' | 'inbound' | 'outbound' | 'return';

const PURCHASE_TABS: { id: PurchaseTab; label: string }[] = [
  { id: 'main', label: '主信息' },
  { id: 'payment', label: '付款核销' },
  { id: 'invoice', label: '进项开票' },
  { id: 'inbound', label: '入库单（SN回写资产）' },
  { id: 'outbound', label: '出库单' },
  { id: 'return', label: '采购退还' },
];

export const PurchaseContractBoardPage: React.FC = () => {
  const {
    getVisibleHubRows,
    openStartWorkflow,
    updateHubRow,
    recordPurchasePayment,
    addContractExecRecord,
    syncContractToErp,
    pushToast,
  } = useOAStore();

  const purchases = getVisibleHubRows('purchaseContracts');
  const salesContracts = getVisibleHubRows('salesContracts');

  const [statusFilter, setStatusFilter] = useState('全部');
  const [keyword, setKeyword] = useState('');
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<PurchaseTab>('main');

  // 付款核销表单
  const [payAmount, setPayAmount] = useState('');
  const [payRemark, setPayRemark] = useState('');
  // 进项开票表单
  const [invAmount, setInvAmount] = useState('');
  const [invCode, setInvCode] = useState('');
  const [invRemark, setInvRemark] = useState('');
  // 入库单（批量录入 SN 码 -> 自动回写客户资产台账）
  const [snInput, setSnInput] = useState('');
  const [inboundRemark, setInboundRemark] = useState('');
  // 出库 / 退还表单
  const [outRemark, setOutRemark] = useState('');
  const [returnAmount, setReturnAmount] = useState('');
  const [returnRemark, setReturnRemark] = useState('');

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const list = purchases.filter((row) => {
      if (statusFilter !== '全部' && row.status !== statusFilter) return false;
      if (kw) {
        return (
          row.title.toLowerCase().includes(kw) ||
          row.customer.toLowerCase().includes(kw) ||
          row.code.toLowerCase().includes(kw) ||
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
        return dir === 'asc' ? (Number(av) || 0) - (Number(bv) || 0) : (Number(bv) || 0) - (Number(av) || 0);
      }
      return dir === 'asc'
        ? String(av ?? '').localeCompare(String(bv ?? ''), 'zh-CN')
        : String(bv ?? '').localeCompare(String(av ?? ''), 'zh-CN');
    });
  }, [purchases, statusFilter, keyword, sortState]);

  const metrics = useMemo(() => {
    const totalAmt = filtered.reduce((s, r) => s + (r.amount || 0), 0);
    const paidAmt = filtered.reduce(
      (s, r) => s + (r.receivedAmount ?? Math.round(((r.amount || 0) * (r.progress || 0)) / 100)),
      0
    );
    const invAmt = filtered.reduce((s, r) => s + (r.invoiceAmount || 0), 0);
    const synced = filtered.filter((r) => r.erpSynced).length;
    const payRate = totalAmt > 0 ? Math.round((paidAmt / totalAmt) * 100) : 0;
    const invRate = totalAmt > 0 ? Math.round((invAmt / totalAmt) * 100) : 0;
    return { totalAmt, paidAmt, invAmt, synced, payRate, invRate };
  }, [filtered]);

  const activeRow = useMemo(() => purchases.find((p) => p.id === activeId) || null, [purchases, activeId]);

  const linkedSales = useMemo(
    () =>
      activeRow
        ? salesContracts.find(
            (s) => s.code === activeRow.linkedContractCode || s.linkedPurchaseCode === activeRow.code
          ) || null
        : null,
    [activeRow, salesContracts]
  );

  const activePaid = activeRow
    ? activeRow.receivedAmount ?? Math.round(((activeRow.amount || 0) * (activeRow.progress || 0)) / 100)
    : 0;
  const activeUnpaid = activeRow ? Math.max(0, (activeRow.amount || 0) - activePaid) : 0;
  const activeRecords = activeRow?.contractExecRecords || [];

  const getStageIndex = (row: HubRow) => {
    if (row.status === '已完成') return 5;
    if (row.status === '草稿') return 0;
    const p = row.progress || 20;
    if (p >= 85) return 4;
    if (p >= 60) return 3;
    if (p >= 35) return 2;
    return 1;
  };

  const launchPurchaseWorkflow = () => {
    const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_purchase_contract') || WORKFLOW_TEMPLATES[0];
    openStartWorkflow(tpl);
  };

  return (
    <PageShell>
      <MetricBand cols={4}>
        <MetricTile
          label="上游采购总额"
          value={`¥${(metrics.totalAmt / 10000).toFixed(1)}`}
          unit={`万 · ${filtered.length} 单`}
          icon={<ShoppingCart className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="已核销付款 / 待付余额"
          value={`¥${(metrics.paidAmt / 10000).toFixed(1)}`}
          unit={`万 · 待付 ¥${(Math.max(0, metrics.totalAmt - metrics.paidAmt) / 10000).toFixed(1)}万`}
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={metrics.payRate}
        />
        <MetricTile
          label="进项专票收票进度"
          value={`${metrics.invRate}%`}
          unit={`已收票 ¥${(metrics.invAmt / 10000).toFixed(1)}万`}
          icon={<FileSpreadsheet className="h-3.5 w-3.5" />}
          tone="amber"
          progress={metrics.invRate}
        />
        <MetricTile
          label="ERP 采销双推同步"
          value={`${metrics.synced}/${filtered.length}`}
          unit="实时回写库存"
          icon={<RefreshCw className="h-3.5 w-3.5" />}
          tone="violet"
        />
      </MetricBand>

      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <FilterPillGroup
          layoutId="pc-status-filter"
          value={statusFilter}
          onChange={setStatusFilter}
          options={['全部', '草稿', '进行中', '已完成', '已作废'].map((s) => ({ value: s, label: s }))}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索采购单号、供应商、关联销单..."
            widthClass="w-56"
          />
          <button type="button" onClick={launchPurchaseWorkflow} className="oa-btn-brand h-8 px-3.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新增采购合同
          </button>
        </div>
      </FilterToolbar>

      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full min-w-[880px] text-xs">
            <thead>
              <tr>
                <SortableTh
                  label="采购合同与关联销售单"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-4 pr-2"
                />
                <th className="px-2.5 py-2.5">上游供应商 / 负责人</th>
                <SortableTh
                  label="采购含税额"
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className="px-2.5"
                />
                <th className="whitespace-nowrap px-2.5 py-2.5">付款核销进度</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">入库/进项票</th>
                <th className="whitespace-nowrap px-2.5 py-2.5">状态 / ERP</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={7}
                  title="暂无符合条件的上游采购合同"
                  onReset={() => {
                    setStatusFilter('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                filtered.map((row) => {
                  const paid = row.receivedAmount ?? Math.round(((row.amount || 0) * (row.progress || 0)) / 100);
                  const payPct = row.amount ? Math.min(100, Math.round((paid / row.amount) * 100)) : 0;
                  const inboundCnt = (row.contractExecRecords || []).filter((e) => e.kind === 'inbound').length;
                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setActiveId(row.id);
                        setDetailTab('main');
                      }}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="max-w-[240px] pl-4 pr-2 py-2.5">
                        <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]" title={row.title}>
                          {row.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                          {row.linkedContractCode && (
                            <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#1D46B8]">
                              销 {row.linkedContractCode.slice(-4)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[200px] px-2.5 py-2.5">
                        <div className="truncate font-medium text-slate-800" title={row.customer}>
                          {row.customer}
                        </div>
                        <div className="mt-1">
                          <AvatarChip name={row.owner} showName size="sm" />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                        <AmountCell value={Number(((row.amount || 0) / 10000).toFixed(1))} unit="万" decimals={1} />
                        <div className="mt-0.5 text-[10.5px] tabular-nums text-slate-400">{row.date}</div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5">
                        <div className="font-semibold tabular-nums text-slate-800">
                          ¥{(paid / 10000).toFixed(1)}万
                          <span className="ml-1 text-[10.5px] font-normal text-slate-400">{payPct}%</span>
                        </div>
                        <div className="mt-1">
                          <ProgressBar
                            value={payPct}
                            showLabel={false}
                            widthClass="w-16"
                            tone={payPct >= 100 ? 'emerald' : 'brand'}
                          />
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5 text-[11px] tabular-nums text-slate-600">
                        <div>入库 {inboundCnt} 批</div>
                        <div className="text-slate-400">
                          进项票 ¥{((row.invoiceAmount || 0) / 10000).toFixed(1)}万
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge value={row.status} />
                          {row.erpSynced ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F] ring-1 ring-emerald-200/80">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              ERP
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => syncContractToErp(row.id, 'purchaseContracts')}
                              className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309] hover:bg-amber-100"
                            >
                              推ERP
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <ActionPill
                          onClick={() => {
                            setActiveId(row.id);
                            setDetailTab('main');
                          }}
                        >
                          6联履约
                        </ActionPill>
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
            { label: '采购总额', value: `¥${(metrics.totalAmt / 10000).toFixed(1)}万`, tone: 'brand' },
            { label: '付款率', value: `${metrics.payRate}%`, tone: 'emerald' },
          ]}
        />
      </DataTableCard>

      {/* 上游采购合同 6 页签履约详情抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveId(null)}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · 供应商：${activeRow.customer}` : ''}
        badge={activeRow ? <StatusBadge value={activeRow.status} /> : undefined}
        tone={activeRow?.status === '已完成' ? 'emerald' : 'brand'}
        widthClass="max-w-4xl"
        headerExtra={
          activeRow ? (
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
          activeRow ? (
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs text-slate-500">
                关联下游销售合同：{linkedSales ? `${linkedSales.code}（${linkedSales.customer}）` : '暂未绑定销售单'}
              </span>
              {activeRow.status !== '已完成' ? (
                <button
                  type="button"
                  onClick={() => {
                    updateHubRow('purchaseContracts', activeRow.id, { status: '已完成', progress: 100 });
                    pushToast(`${activeRow.code} 已完结归档`, 'success');
                  }}
                  className="oa-btn-brand text-xs"
                >
                  标记采购履约完成
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F8A5F]">
                  <CheckCircle2 className="h-4 w-4" />
                  上游采购已完结
                </span>
              )}
            </div>
          ) : null
        }
      >
        {activeRow && (() => {
          const payPct = activeRow.amount ? Math.min(100, Math.round((activePaid / activeRow.amount) * 100)) : 0;
          return (
            <div className="space-y-4 text-xs">
              <DrawerSection>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                    <RingGauge value={payPct} size={64} strokeWidth={6} color={payPct >= 100 ? '#0F8A5F' : '#2356D8'} subLabel="已付款" />
                    <div>
                      <div className="text-[11px] text-slate-400">采购含税总额</div>
                      <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                        ¥{(activeRow.amount || 0).toLocaleString('zh-CN')}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        进项收票 ¥{(activeRow.invoiceAmount || 0).toLocaleString('zh-CN')}
                      </div>
                    </div>
                  </div>
                  <DrawerKvGrid
                    cols={3}
                    className="flex-1"
                    items={[
                      { label: '已付货款', value: <span className="tabular-nums text-[#0F8A5F]">¥{activePaid.toLocaleString('zh-CN')}</span> },
                      { label: '剩余应付', value: <span className={`tabular-nums ${activeUnpaid > 0 ? 'text-[#DC2626]' : 'text-slate-400'}`}>¥{activeUnpaid.toLocaleString('zh-CN')}</span> },
                      { label: '商务负责人', value: <AvatarChip name={activeRow.owner} size="sm" /> },
                    ]}
                  />
                </div>
              </DrawerSection>

              <DrawerStepRail
                steps={PURCHASE_STAGES.map((s) => ({ key: s, label: s }))}
                currentIndex={getStageIndex(activeRow)}
                completedAll={activeRow.status === '已完成'}
              />

              <DrawerSection noPadding>
                <div className="flex flex-wrap items-center gap-1.5 border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-2.5">
                  {PURCHASE_TABS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        detailTab === t.id
                          ? 'bg-[#2356D8] text-white shadow-sm'
                          : 'bg-white text-slate-600 ring-1 ring-[#E2E8F0] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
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
                        { label: '采购单号', value: <CodeChip value={activeRow.code} /> },
                        { label: '供应商名称', value: activeRow.customer },
                        {
                          label: '主品牌',
                          value: <StatusBadge value={activeRow.brand || '深信服'} />,
                        },
                        { label: '关联销售合同', value: linkedSales ? `${linkedSales.code} · ${linkedSales.customer}` : activeRow.linkedContractCode || '无' },
                        { label: '下单日期', value: <span className="tabular-nums">{activeRow.date}</span> },
                        { label: '交期与备注', value: activeRow.extra || '按合约排期供货' },
                      ]}
                    />
                  )}

                  {detailTab === 'payment' && (
                    <div className="space-y-3 rounded-xl border border-[#C7D8FE]/90 bg-[#EEF3FF]/40 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                          <Banknote className="h-4 w-4 text-[#2356D8]" />
                          登记对上游供应商付款核销
                        </span>
                        {activeUnpaid > 0 && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPayAmount(String(Math.min(activeUnpaid, Math.round((activeRow.amount || 0) * 0.5))))}
                              className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#1D46B8] ring-1 ring-[#C7D8FE]"
                            >
                              50% 到货款
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayAmount(String(activeUnpaid))}
                              className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-emerald-200"
                            >
                              全额结清
                            </button>
                          </div>
                        )}
                      </div>
                      {activeUnpaid > 0 ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <input
                            type="number"
                            value={payAmount}
                            onChange={(e) => setPayAmount(e.target.value)}
                            placeholder={`待付 ¥${activeUnpaid.toLocaleString('zh-CN')}`}
                            className="oa-input h-8 py-1 tabular-nums sm:col-span-5"
                          />
                          <input
                            value={payRemark}
                            onChange={(e) => setPayRemark(e.target.value)}
                            placeholder="付款银行回单号 / 摘要"
                            className="oa-input h-8 py-1 sm:col-span-4"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const ok = recordPurchasePayment(activeRow.id, Number(payAmount), payRemark);
                              if (ok) {
                                setPayAmount('');
                                setPayRemark('');
                              }
                            }}
                            className="oa-btn-brand h-8 justify-center sm:col-span-3"
                          >
                            登记付款
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-lg bg-emerald-50 px-3 py-2 font-medium text-[#0F8A5F]">
                          本采购单货款已 100% 结清。
                        </div>
                      )}
                    </div>
                  )}

                  {detailTab === 'invoice' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5 sm:grid-cols-12">
                        <input
                          type="number"
                          value={invAmount}
                          onChange={(e) => setInvAmount(e.target.value)}
                          placeholder="进项发票含税金额"
                          className="oa-input h-8 py-1 tabular-nums sm:col-span-4"
                        />
                        <input
                          value={invCode}
                          onChange={(e) => setInvCode(e.target.value)}
                          placeholder="进项专票号码（如 INV-88321）"
                          className="oa-input h-8 py-1 sm:col-span-4"
                        />
                        <input
                          value={invRemark}
                          onChange={(e) => setInvRemark(e.target.value)}
                          placeholder="税率/备注（13%专票）"
                          className="oa-input h-8 py-1 sm:col-span-2"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!Number(invAmount)) return;
                            addContractExecRecord('purchaseContracts', activeRow.id, {
                              kind: 'invoice',
                              code: invCode.trim() || `JIN-${Date.now().toString().slice(-5)}`,
                              date: new Date().toISOString().slice(0, 10),
                              amount: Number(invAmount),
                              remark: invRemark.trim() || '上游供应商进项专票抵扣登记',
                            });
                            setInvAmount('');
                            setInvCode('');
                            setInvRemark('');
                          }}
                          className="oa-btn-brand h-8 justify-center sm:col-span-2"
                        >
                          登记进项票
                        </button>
                      </div>
                      <div className="space-y-2">
                        {activeRecords.filter((r) => r.kind === 'invoice').length === 0 ? (
                          <div className="rounded-lg border border-dashed border-[#CBD5E1] py-5 text-center text-slate-400">
                            暂无进项专票登记记录
                          </div>
                        ) : (
                          activeRecords
                            .filter((r) => r.kind === 'invoice')
                            .map((r) => (
                              <div key={r.id} className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5">
                                <div>
                                  <span className="font-mono font-semibold text-[#1D46B8]">{r.code}</span>
                                  <span className="ml-2 text-slate-600">{r.remark}</span>
                                </div>
                                <div className="flex items-center gap-3 tabular-nums">
                                  <span className="font-bold text-[#0F8A5F]">¥{(r.amount || 0).toLocaleString('zh-CN')}</span>
                                  <span className="text-[11px] text-slate-400">{r.date}</span>
                                </div>
                              </div>
                            ))
                        )}
                      </div>
                    </div>
                  )}

                  {detailTab === 'inbound' && (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
                        <div className="mb-2 flex items-center gap-1.5 font-semibold text-[#0F8A5F]">
                          <PackageCheck className="h-4 w-4" />
                          扫码入库并自动生成客户资产 SN 台账（支持逗号/换行批量录入）
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                          <input
                            value={snInput}
                            onChange={(e) => setSnInput(e.target.value)}
                            placeholder="输入设备 SN 序列号，多个用逗号隔开（如 SF-2026-8801, SF-2026-8802）"
                            className="oa-input h-8 py-1 font-mono sm:col-span-6"
                          />
                          <input
                            value={inboundRemark}
                            onChange={(e) => setInboundRemark(e.target.value)}
                            placeholder="仓库库位 / 验货备注"
                            className="oa-input h-8 py-1 sm:col-span-3"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const codes = snInput
                                .split(/[,，\s]+/)
                                .map((s) => s.trim())
                                .filter(Boolean);
                              addContractExecRecord('purchaseContracts', activeRow.id, {
                                kind: 'inbound',
                                code: `RK-${Date.now().toString().slice(-6)}`,
                                date: new Date().toISOString().slice(0, 10),
                                snCodes: codes.length ? codes : [`SN-${activeRow.code.slice(-4)}-01`],
                                remark: inboundRemark.trim() || '深圳中心主仓扫码入库并写入客户资产台账',
                              });
                              setSnInput('');
                              setInboundRemark('');
                            }}
                            className="oa-btn-brand h-8 justify-center sm:col-span-3"
                          >
                            入库并回写资产
                          </button>
                        </div>
                      </div>
                      <div className="space-y-2">
                        {activeRecords.filter((r) => r.kind === 'inbound').length === 0 ? (
                          <div className="rounded-lg border border-dashed border-[#CBD5E1] py-5 text-center text-slate-400">
                            尚未录入入库单；录入 SN 序列号后将自动同步至「客户资产信息」台账
                          </div>
                        ) : (
                          activeRecords
                            .filter((r) => r.kind === 'inbound')
                            .map((r) => (
                              <div key={r.id} className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5">
                                <div className="flex items-center justify-between">
                                  <span className="font-mono font-semibold text-[#1D46B8]">{r.code}</span>
                                  <span className="text-[11px] tabular-nums text-slate-400">{r.date} · {r.operator}</span>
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
                            ))
                        )}
                      </div>
                    </div>
                  )}

                  {detailTab === 'outbound' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap gap-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
                        <input
                          value={outRemark}
                          onChange={(e) => setOutRemark(e.target.value)}
                          placeholder="填写领料/调拨出库发运信息（顺丰单号/收货人）"
                          className="oa-input h-8 flex-1 py-1"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            addContractExecRecord('purchaseContracts', activeRow.id, {
                              kind: 'outbound',
                              code: `CK-${Date.now().toString().slice(-6)}`,
                              date: new Date().toISOString().slice(0, 10),
                              remark: outRemark.trim() || '采购转销售调拨出库发运完成',
                            });
                            setOutRemark('');
                          }}
                          className="oa-btn-brand h-8 px-3"
                        >
                          <PackageMinus className="h-3.5 w-3.5" />
                          生成调拨出库单
                        </button>
                      </div>
                      {activeRecords.filter((r) => r.kind === 'outbound').map((r) => (
                        <div key={r.id} className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5">
                          <div>
                            <span className="font-mono font-semibold text-[#1D46B8]">{r.code}</span>
                            <span className="ml-2 text-slate-600">{r.remark}</span>
                          </div>
                          <span className="text-[11px] text-slate-400">{r.date}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {detailTab === 'return' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-2 rounded-xl border border-rose-200/80 bg-rose-50/35 p-3.5 sm:grid-cols-12">
                        <input
                          type="number"
                          value={returnAmount}
                          onChange={(e) => setReturnAmount(e.target.value)}
                          placeholder="退货冲红金额"
                          className="oa-input h-8 py-1 tabular-nums sm:col-span-4"
                        />
                        <input
                          value={returnRemark}
                          onChange={(e) => setReturnRemark(e.target.value)}
                          placeholder="DOA 换货或采购退还原因"
                          className="oa-input h-8 py-1 sm:col-span-5"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            addContractExecRecord('purchaseContracts', activeRow.id, {
                              kind: 'return',
                              code: `TH-${Date.now().toString().slice(-6)}`,
                              date: new Date().toISOString().slice(0, 10),
                              amount: Number(returnAmount) || 0,
                              remark: returnRemark.trim() || '上游供应商采购退还单据',
                            });
                            setReturnAmount('');
                            setReturnRemark('');
                          }}
                          className="oa-btn-ghost h-8 justify-center border-rose-200 text-[#BE123C] sm:col-span-3"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          登记采购退还
                        </button>
                      </div>
                      {activeRecords.filter((r) => r.kind === 'return').map((r) => (
                        <div key={r.id} className="flex items-center justify-between rounded-lg border border-rose-200/70 bg-white px-3.5 py-2.5">
                          <div>
                            <span className="font-mono font-semibold text-[#BE123C]">{r.code}</span>
                            <span className="ml-2 text-slate-600">{r.remark}</span>
                          </div>
                          <span className="font-semibold tabular-nums text-[#BE123C]">
                            ¥{(r.amount || 0).toLocaleString('zh-CN')} · {r.date}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>
    </PageShell>
  );
};
