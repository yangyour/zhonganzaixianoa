import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  FileText,
  Plus,
  Send,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Drawer, DrawerKvGrid, DrawerSection, DrawerStepRail } from '@/components/common/Drawer';
import { PriceApprovalDecisionPanel } from '@/components/workflow/PriceApprovalDecisionPanel';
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
  SurfaceCard,
} from '@/components/ui/StripeKit';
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
import type { HubRow, OverviewHubType } from '@/types/oa';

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
    stageTabs: ['全部', '审批草稿', '审批中', '审批完成', '已作废'],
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
    stageTabs: ['全部', '机会分析', '机会验证', '机会跟进', '机会成交', '机会丢单'],
  },
  productOp: {
    title: '产品经营管理',
    ctaLabel: '发起协同',
    templateCode: 'wf_task',
    stageTabs: ['全部', '已渗透', '待挖掘'],
    brandChips: true,
  },
};

export const OverviewHubPage: React.FC<OverviewHubPageProps> = ({ hub }) => {
  const navigate = useNavigate();
  const {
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
  const rows = getVisibleHubRows(hub);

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

  useEffect(() => {
    setTopTab(cfg.topTabs?.[0] || '');
    setStageTab('全部');
    setBrandChip('全部');
    setKeyword('');
    setSortState(null);
    setActiveRowId(null);
    setPayAmountInput('');
    setPayRemarkInput('');
  }, [hub, cfg]);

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

  const activeRow = useMemo(() => rows.find((r) => r.id === activeRowId) || null, [rows, activeRowId]);

  const linearStages = useMemo(
    () => cfg.stageTabs.filter((s) => !['全部', '已作废', '作废', '已取消', '机会丢单'].includes(s)),
    [cfg.stageTabs]
  );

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
    const total = Math.max(1, filtered.length);
    const specialCnt = filtered.filter((r) => r.isSpecialPrice || (r.salesDiscountRate ?? 78) < 80).length;
    const normalCnt = filtered.length - specialCnt;
    const selfCnt = filtered.filter((r) => r.businessType !== '过单').length;
    const passCnt = filtered.length - selfCnt;
    const ourSvcCnt = filtered.filter((r) => (r.serviceType || '我司服务') === '我司服务').length;
    const vendorSvcCnt = filtered.filter((r) => r.serviceType === '原厂服务').length;
    const otherSvcCnt = Math.max(0, filtered.length - ourSvcCnt - vendorSvcCnt);
    const lowMarginCnt = filtered.filter((r) => (r.marginRate ?? 24) < 18).length;
    return {
      specialPct: Math.round((specialCnt / total) * 100),
      normalPct: Math.round((normalCnt / total) * 100),
      selfPct: Math.round((selfCnt / total) * 100),
      passPct: Math.round((passCnt / total) * 100),
      ourSvcPct: Math.round((ourSvcCnt / total) * 100),
      vendorSvcPct: Math.round((vendorSvcCnt / total) * 100),
      otherSvcPct: Math.max(0, 100 - Math.round((ourSvcCnt / total) * 100) - Math.round((vendorSvcCnt / total) * 100)),
      specialCnt,
      selfCnt,
      passCnt,
      lowMarginCnt,
    };
  }, [filtered, hub]);

  return (
    <PageShell>
      {/* 商业化指标概览带 */}
      <MetricBand cols={3}>
        <MetricTile
          label="当前筛选单据"
          value={filtered.length}
          unit={`共 ${rows.length} 条记录`}
          icon={<FileText className="h-3.5 w-3.5" />}
          tone="brand"
          sparkline={[Math.max(1, rows.length - 2), Math.max(1, rows.length - 1), rows.length, Math.max(1, filtered.length)]}
        />
        <MetricTile
          label={
            hub === 'salesContracts'
              ? '累计签约 / 已回款'
              : summaryStats.totalAmount > 0
              ? '涉及汇总金额'
              : '已完成 / 达标单据'
          }
          value={
            summaryStats.totalAmount > 0
              ? `¥${(summaryStats.totalAmount / 10000).toFixed(1)}`
              : summaryStats.completedCount
          }
          unit={
            hub === 'salesContracts'
              ? `万 · 已收 ¥${(summaryStats.totalReceived / 10000).toFixed(1)}万`
              : summaryStats.totalAmount > 0
              ? '万元'
              : '项已达标'
          }
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
          sparkline={[38, 49, 44, 62, 58, 76]}
          highlight
        />
        <MetricTile
          label={hub === 'salesContracts' ? '综合回款核销率' : summaryStats.avgProgress !== null ? '平均推进进度' : '整体完成占比'}
          value={`${progressMetric}%`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="amber"
          progress={progressMetric}
        />
      </MetricBand>

      {/* 价格审批专属：顶部三图结构统计（服务类型 / 特价单 / 自产过单） */}
      {hub === 'priceApproval' && priceStructure && (
        <div className="grid grid-cols-1 gap-3 px-6 pt-3 lg:grid-cols-3">
          <SurfaceCard title="服务类型占比" tone="brand">
            <CategoryBar
              height={9}
              segments={[
                { label: '我司服务', value: priceStructure.ourSvcPct, displayValue: `${priceStructure.ourSvcPct}%`, color: '#2356D8' },
                { label: '原厂服务', value: priceStructure.vendorSvcPct, displayValue: `${priceStructure.vendorSvcPct}%`, color: '#0F8A5F' },
                { label: '其他/无', value: priceStructure.otherSvcPct, displayValue: `${priceStructure.otherSvcPct}%`, color: '#94A3B8' },
              ]}
            />
          </SurfaceCard>
          <SurfaceCard title="特价单 vs 正价单" tone="amber">
            <div className="flex items-center gap-3.5">
              <RingGauge value={priceStructure.specialPct} size={56} strokeWidth={5.5} color="#D97706" subLabel="特价" />
              <div className="flex-1 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">特价审批单</span>
                  <span className="font-bold tabular-nums text-[#B45309]">{priceStructure.specialCnt} 单 ({priceStructure.specialPct}%)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">低于18%红线</span>
                  <span className={`font-bold tabular-nums ${priceStructure.lowMarginCnt > 0 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}`}>
                    {priceStructure.lowMarginCnt} 单
                  </span>
                </div>
              </div>
            </div>
          </SurfaceCard>
          <SurfaceCard title="自产 vs 过单结构" tone="emerald">
            <CategoryBar
              height={9}
              segments={[
                { label: `自产 (${priceStructure.selfCnt}单)`, value: priceStructure.selfPct, displayValue: `${priceStructure.selfPct}%`, color: '#0F8A5F' },
                { label: `过单 (${priceStructure.passCnt}单)`, value: priceStructure.passPct, displayValue: `${priceStructure.passPct}%`, color: '#4338CA' },
              ]}
            />
          </SurfaceCard>
        </div>
      )}

      {/* 单行筛选与主行动控制带 */}
      <FilterToolbar className="space-y-2.5">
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
              widthClass="w-52"
            />
            <DensityToggle value={density} onChange={setDensity} />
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
            <button type="button" onClick={() => launchTemplate()} className="oa-btn-brand h-8 px-3.5 text-xs">
              <Plus className="h-3.5 w-3.5" />
              {cfg.ctaLabel}
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 商业化浮卡数据表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[880px] text-[13px]">
            <thead>
              <tr>
                <SortableTh
                  label="项目与编号"
                  sortKey="title"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-5 pr-3"
                />
                <SortableTh
                  label="客户名称"
                  sortKey="customer"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap px-3 py-2.5">负责人</th>
                <SortableTh
                  label={hub === 'priceApproval' ? '销售额' : '金额'}
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  align="right"
                  className="px-3"
                />
                {hub === 'priceApproval' && (
                  <>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">采购成本</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">销售折扣</th>
                    <th className="whitespace-nowrap px-3 py-2.5 text-right">预估毛利</th>
                    <SortableTh
                      label="毛利率"
                      sortKey="marginRate"
                      sortState={sortState}
                      onSort={(k) => setSortState((p) => cycleSort(p, k))}
                      align="right"
                      className="px-3"
                    />
                  </>
                )}
                <SortableTh
                  label="阶段与进展"
                  sortKey="progress"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                {hub !== 'priceApproval' && <th className="whitespace-nowrap px-3 py-2.5">说明</th>}
                <SortableTh
                  label="日期"
                  sortKey="date"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={hub === 'priceApproval' ? 11 : 8}
                  title="暂无匹配单据"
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
              ) : (
                filtered.map((row) => {
                  const salesAmt = row.amount || 0;
                  const margin = row.marginRate ?? 24.5;
                  const purchaseAmt = row.purchaseAmount ?? Math.round(salesAmt * (1 - margin / 100));
                  const grossProfit = Math.max(0, salesAmt - purchaseAmt);
                  const discountPct = row.salesDiscountRate ?? (margin < 20 ? 74.5 : 81.2);
                  return (
                  <tr
                    key={row.id}
                    onClick={() => {
                      setActiveRowId(row.id);
                      setRemarkDraft(row.extra || '');
                      setPayAmountInput('');
                      setPayRemarkInput('');
                    }}
                    className="oa-row group cursor-pointer"
                  >
                    <td className={`max-w-[290px] pl-5 pr-3 ${cellPy}`}>
                      <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                        {row.title}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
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
                    <td className={`max-w-[220px] px-3 ${cellPy} text-xs text-slate-600`}>
                      <div className="truncate" title={row.customer}>{row.customer}</div>
                    </td>
                    <td className={`whitespace-nowrap px-3 ${cellPy} text-xs font-medium text-slate-700`}>
                      <AvatarChip name={row.owner} showName />
                    </td>
                    <td className={`whitespace-nowrap px-3 ${cellPy} text-right text-xs`}>
                      <AmountCell value={row.amount} />
                    </td>
                    {hub === 'priceApproval' && (
                      <>
                        <td className={`whitespace-nowrap px-3 ${cellPy} text-right text-xs tabular-nums text-slate-600`}>
                          ¥{purchaseAmt.toLocaleString('zh-CN')}
                        </td>
                        <td className={`whitespace-nowrap px-3 ${cellPy} text-right text-xs font-semibold tabular-nums text-[#1D46B8]`}>
                          {discountPct.toFixed(1)}%
                        </td>
                        <td className={`whitespace-nowrap px-3 ${cellPy} text-right text-xs font-semibold tabular-nums text-[#0F8A5F]`}>
                          ¥{grossProfit.toLocaleString('zh-CN')}
                        </td>
                        <td className={`whitespace-nowrap px-3 ${cellPy} text-right text-xs font-bold tabular-nums`}>
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 ${
                              margin < 18
                                ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                                : 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                            }`}
                          >
                            {margin.toFixed(1)}%
                          </span>
                        </td>
                      </>
                    )}
                    <td className={`whitespace-nowrap px-3 ${cellPy}`}>
                      <div className="flex items-center gap-2.5">
                        <StatusBadge value={row.status} />
                        {row.progress !== undefined && <ProgressBar value={row.progress} widthClass="w-14" />}
                      </div>
                    </td>
                    {hub !== 'priceApproval' && (
                      <td className={`px-3 ${cellPy} text-xs text-slate-600`}>{row.extra || '-'}</td>
                    )}
                    <td className={`whitespace-nowrap px-3 ${cellPy} text-xs tabular-nums text-slate-400`}>
                      {row.date}
                    </td>
                    <td
                      className={`whitespace-nowrap pl-3 pr-5 ${cellPy} text-right`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => pushToast(`已提醒 ${row.owner} 跟进 ${row.code}`, 'info')}
                          className="rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 opacity-0 transition hover:bg-[#EDF2F7] hover:text-slate-900 group-hover:opacity-100"
                        >
                          催办
                        </button>
                        <ActionPill
                          onClick={() => {
                            setActiveRowId(row.id);
                            setRemarkDraft(row.extra || '');
                            setPayAmountInput('');
                            setPayRemarkInput('');
                          }}
                        >
                          {hub === 'salesContracts' ? '核销/详情' : hub === 'priceApproval' ? '毛利测算' : '详情'}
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
          total={rows.length}
          filteredTotal={filtered.length}
          summaryMetrics={
            summaryStats.totalAmount > 0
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

      {/* 真实专属单据流转与门禁核销抽屉 */}
      <Drawer
        open={Boolean(activeRow)}
        onClose={() => setActiveRowId(null)}
        title={activeRow?.title || ''}
        subtitle={activeRow ? `${activeRow.code} · ${activeRow.customer}` : ''}
        badge={activeRow ? <StatusBadge value={activeRow.status} /> : undefined}
        tone={
          activeRow?.status === '已完成' || activeRow?.status === '完成'
            ? 'emerald'
            : 'brand'
        }
        widthClass={hub === 'priceApproval' ? 'max-w-4xl' : 'max-w-2xl'}
        footer={
          activeRow ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const rowCopy = activeRow;
                    setActiveRowId(null);
                    launchTemplate(rowCopy);
                  }}
                  className="oa-btn-ghost text-xs"
                >
                  发起关联流程
                </button>
                {hub === 'customerOp' && !activeRow.extra?.includes('已转销售线索') && (
                  <button
                    type="button"
                    onClick={() => convertOpToLead(activeRow.id)}
                    className="oa-btn-subtle text-xs"
                  >
                    <Send className="h-3.5 w-3.5" />
                    一键转销售线索
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => updateHubRow(hub, activeRow.id, { extra: remarkDraft })}
                  className="oa-btn-ghost text-xs"
                >
                  保存说明
                </button>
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
                  linearStages.indexOf(activeRow.status) >= 0 &&
                  linearStages.indexOf(activeRow.status) < linearStages.length - 1 && (
                    <button
                      type="button"
                      onClick={() => advanceHubStage(hub, activeRow.id, linearStages)}
                      className="oa-btn-brand text-xs"
                    >
                      <span>推进至「{linearStages[linearStages.indexOf(activeRow.status) + 1]}」</span>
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
                    value: <AvatarChip name={activeRow.owner} size="sm" />,
                  },
                  {
                    label: '含税金额',
                    value: (
                      <span className="tabular-nums text-[#2356D8]">
                        {activeRow.amount ? `¥${activeRow.amount.toLocaleString('zh-CN')}` : '-'}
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

            {hub === 'priceApproval' && (
              <PriceApprovalDecisionPanel
                docNo={activeRow.code}
                customerName={activeRow.customer}
                projectName={activeRow.title}
                salesAmount={activeRow.amount || 928000}
                purchaseAmount={activeRow.purchaseAmount}
                marginRate={activeRow.marginRate}
                salesDiscountRate={activeRow.salesDiscountRate}
                purchaseDiscountRate={activeRow.purchaseDiscountRate}
              />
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
                      ? '已双向同步至 ERP 采购入库与财务应付台账'
                      : '尚未同步 ERP 采购单，可点击右侧按钮即时推送'}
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

            {/* 受控项目交付 4 项验收文档门禁 */}
            {hub === 'projectDelivery' && (
              <div className="rounded-xl border border-[#DCE3EE] bg-[#F8FAFC] p-3.5">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="font-semibold text-slate-800">阶段验收文档核对清单（4项齐备方可结项）</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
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
                <div className="grid grid-cols-2 gap-2">
                  {DELIVERY_CHECK_LABELS.map((doc, idx) => (
                    <label
                      key={doc}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 transition ${
                        deliveryChecks[idx]
                          ? 'border-emerald-200 bg-emerald-50/50 text-[#0F8A5F]'
                          : 'border-[#E2E8F0] bg-white text-slate-700 hover:border-[#C7D8FE]'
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
                  <p className="mt-2 text-[11px] text-[#B45309]">
                    齐备全部 4 项验收件后即可结项。
                  </p>
                )}
              </div>
            )}

            {/* 受控续费防虚报核定项 */}
            {hub === 'renewProject' && (
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-amber-900">续签前核验项</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 ring-1 ring-amber-200">
                    {renewalChecks.filter(Boolean).length}/2 已核定
                  </span>
                </div>
                <div className="space-y-2 text-[11.5px] text-amber-900/90">
                  {RENEWAL_CHECK_LABELS.map((label, idx) => (
                    <label
                      key={label}
                      className="flex cursor-pointer items-center gap-2 rounded-lg border border-amber-200/70 bg-white/90 px-2.5 py-2"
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
                  <p className="mt-2 text-[11px] text-amber-800">
                    核验通过后自动生成续约合同。
                  </p>
                )}
              </div>
            )}

            {/* 销售合同实时回款核销与财务自动记账面板 */}
            {hub === 'salesContracts' && (
              <div className="space-y-3 rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/50 p-3.5">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-lg bg-white/90 px-3 py-2">
                    <div className="text-[11px] text-slate-500">已核销回款</div>
                    <div className="mt-0.5 font-bold tabular-nums text-[#0F8A5F]">
                      ¥{activeReceived.toLocaleString('zh-CN')}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/90 px-3 py-2">
                    <div className="text-[11px] text-slate-500">待收余额</div>
                    <div className="mt-0.5 font-bold tabular-nums text-[#DC2626]">
                      ¥{activeRemaining.toLocaleString('zh-CN')}
                    </div>
                  </div>
                  <div className="rounded-lg bg-white/90 px-3 py-2">
                    <div className="text-[11px] text-slate-500">回款比例</div>
                    <div className="mt-0.5 font-bold tabular-nums text-[#1D46B8]">
                      {activeRow.progress ?? 0}%
                    </div>
                  </div>
                </div>

                {activeRemaining > 0 ? (
                  <div className="rounded-lg border border-[#DCE3EE] bg-white p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                        <Banknote className="h-3.5 w-3.5 text-[#0F8A5F]" />
                        登记本次回款核销（同步生成财务流水与核销单）
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setPayAmountInput(String(Math.min(activeRemaining, Math.round((activeRow.amount || 0) * 0.3))))
                          }
                          className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8] hover:bg-[#E0E9FF]"
                        >
                          30% 节点款
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayAmountInput(String(activeRemaining))}
                          className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-[#0F8A5F] hover:bg-emerald-100"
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
                        className="oa-btn-brand h-8 justify-center px-3 text-xs sm:col-span-3"
                      >
                        核销入账
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 font-medium text-[#0F8A5F]">
                    <CheckCircle2 className="h-4 w-4" />
                    该合同应收款已 100% 核销闭环，相关凭证已归档至财务中心。
                  </div>
                )}
              </div>
            )}

            <DrawerSection title="进展说明与跟进记录" icon={<CheckCircle2 className="h-3.5 w-3.5" />} tone="cyan">
              <textarea
                rows={3}
                value={remarkDraft}
                onChange={(e) => setRemarkDraft(e.target.value)}
                className="oa-input"
                placeholder="记录最新跟进情况..."
              />
            </DrawerSection>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
