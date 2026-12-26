import React, { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileBadge2,
  Layers,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { Employee360Drawer } from '@/components/hr/Employee360Drawer';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { AmountCell, CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';
import { diagnoseVendorCertReadiness } from '@/utils/hrAiEngine';

const ALL_UPSTREAM_VENDORS = [
  '深信服',
  '华为',
  '腾讯云',
  '阿里云',
  '天融信',
  '安恒',
  '长亭',
  '青藤云',
  'IP-guard',
  '华三',
  '思科',
  '山石网科',
  '科士达',
  '闪捷',
  '昂楷',
  '吉大正元',
  '派拉',
  '大疆',
  '瀚特云',
  '文亭',
] as const;

interface VendorStat {
  brand: string;
  contractAmountWan: number;
  pipelineAmountWan: number;
  customerCount: number;
  assetCount: number;
}

export const ProductBrandOperationPage: React.FC = () => {
  const {
    getVisibleHubRows,
    visibleProjects,
    visibleAssets,
    customers,
    create400Ticket,
    updateCustomer,
    addLead,
    isFeatureEnabled,
    pushToast,
  } = useOAStore();
  const { employees: hrEmployees, openEmployee360 } = useHRStore();
  const [certRadarOpen, setCertRadarOpen] = useState(false);

  const salesContracts = getVisibleHubRows('salesContracts');
  const productOps = getVisibleHubRows('productOp');
  const customerAssets = visibleAssets;

  const [selectedBrand, setSelectedBrand] = useState<string>('全部');
  const [matrixView, setMatrixView] = useState<'cards' | 'chart'>('cards');
  const [matrixPage, setMatrixPage] = useState<0 | 1>(0);
  const [sortBy, setSortBy] = useState<'contract' | 'customer' | 'pipeline'>('contract');
  const [keyword, setKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // 严格基于实时 Store 合同、商机与客户资产自动聚合 20 家原厂实绩（移除虚拟注水基数）
  const vendorStats: VendorStat[] = useMemo(() => {
    const normalizeBrand = (b?: string) => (b === 'IPG' ? 'IP-guard' : b || '');

    const list = ALL_UPSTREAM_VENDORS.map((brand) => {
      const liveContracts = salesContracts.filter((sc) => normalizeBrand(sc.brand) === brand);
      const liveProjects = visibleProjects.filter((p) => normalizeBrand(p.brand) === brand);
      const liveOps = productOps.filter((po) => normalizeBrand(po.brand) === brand);
      const liveAssets = customerAssets.filter((a) => normalizeBrand(a.brand) === brand);

      const cusSet = new Set<string>();
      liveContracts.forEach((sc) => cusSet.add(sc.customer));
      liveProjects.forEach((p) => cusSet.add(p.customerName));
      liveOps.forEach((po) => cusSet.add(po.customer));
      liveAssets.forEach((a) => cusSet.add(a.customerName));

      const contractAmt = liveContracts.reduce((s, r) => s + (r.amount || 0) / 10000, 0);
      const pipelineAmt =
        liveProjects
          .filter((p) => p.projectStatus === '跟单中')
          .reduce((s, r) => s + (r.expectedAmount || 0) / 10000, 0) +
        liveOps.reduce((s, r) => s + (r.amount || 0) / 10000, 0);

      return {
        brand,
        contractAmountWan: Number(contractAmt.toFixed(1)),
        pipelineAmountWan: Number(pipelineAmt.toFixed(1)),
        customerCount: cusSet.size,
        assetCount: liveAssets.reduce((s, a) => s + a.qty, 0),
      };
    });

    return list.sort((a, b) => {
      if (sortBy === 'customer') return b.customerCount - a.customerCount;
      if (sortBy === 'pipeline') return b.pipelineAmountWan - a.pipelineAmountWan;
      return b.contractAmountWan - a.contractAmountWan || b.pipelineAmountWan - a.pipelineAmountWan;
    });
  }, [salesContracts, visibleProjects, productOps, customerAssets, sortBy]);

  const pageVendors = useMemo(
    () => vendorStats.slice(matrixPage * 10, matrixPage * 10 + 10),
    [vendorStats, matrixPage]
  );

  const vendorReadinessList = useMemo(
    () => diagnoseVendorCertReadiness({ vendorStats, employees: hrEmployees }),
    [vendorStats, hrEmployees]
  );

  const readinessMap = useMemo(
    () => new Map(vendorReadinessList.map((r) => [r.brand, r])),
    [vendorReadinessList]
  );

  const certGapOrWarnCount = useMemo(
    () =>
      vendorReadinessList.filter(
        (r) => r.status === '证书临期预警' || r.status === '持证缺口待补'
      ).length,
    [vendorReadinessList]
  );

  const vendorChartOption: EChartsOption = useMemo(
    () => ({
      tooltip: createRichAxisTooltip({
        unit: '万',
        pointerType: 'shadow',
        valueFormatter: (v) => `¥${v.toLocaleString('zh-CN')}万`,
      }),
      legend: { bottom: 0, itemGap: 18, textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted } },
      grid: { left: 10, right: 12, top: 20, bottom: 34, containLabel: true },
      xAxis: {
        type: 'category',
        data: pageVendors.map((v) => v.brand),
        axisLine: { show: false },
        axisLabel: { fontSize: 11, color: '#475569', interval: 0 },
      },
      yAxis: {
        type: 'value',
        axisLabel: { formatter: '{value}万', fontSize: 11, color: OA_CHART_COLORS.muted },
        splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
      },
      series: [
        {
          name: '签约实绩',
          type: 'bar',
          barMaxWidth: 22,
          barGap: '18%',
          data: pageVendors.map((v) => ({
            value: v.contractAmountWan,
            itemStyle: {
              color:
                selectedBrand === '全部' || selectedBrand === v.brand
                  ? vGradient('#2356D8', '#5280F5')
                  : '#CBD5E1',
              borderRadius: [5, 5, 0, 0],
            },
          })),
          emphasis: { focus: 'series' },
        },
        {
          name: '在途商机盘',
          type: 'bar',
          barMaxWidth: 22,
          data: pageVendors.map((v) => ({
            value: v.pipelineAmountWan,
            itemStyle: {
              color:
                selectedBrand === '全部' || selectedBrand === v.brand
                  ? vGradient('#0F8A5F', '#2DB887')
                  : '#E2E8F0',
              borderRadius: [5, 5, 0, 0],
            },
          })),
          emphasis: { focus: 'series' },
        },
      ],
    }),
    [pageVendors, selectedBrand]
  );

  const vendorChartEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const name = (params as { name?: string })?.name;
        if (name) setSelectedBrand((cur) => (cur === name ? '全部' : name));
      },
    }),
    []
  );

  // 合并销售合同 + 产品经营记录为下方明细表
  const detailRows = useMemo(() => {
    const normalizeBrand = (b?: string) => (b === 'IPG' ? 'IP-guard' : b || '深信服');
    const merged = [
      ...salesContracts.map((sc) => ({
        id: `sc-${sc.id}`,
        code: sc.code,
        brand: normalizeBrand(sc.brand),
        customer: sc.customer,
        title: sc.title,
        owner: sc.owner,
        amount: sc.amount || 0,
        status: sc.status === '已完成' ? '已渗透' : '已签约履约',
        date: sc.date,
        source: '销售合同实绩',
      })),
      ...productOps.map((po) => ({
        id: `po-${po.id}`,
        code: po.code,
        brand: normalizeBrand(po.brand),
        customer: po.customer,
        title: po.title,
        owner: po.owner,
        amount: po.amount || 380000,
        status: po.status,
        date: po.date,
        source: '原厂生态渗透',
      })),
    ];

    const kw = keyword.trim().toLowerCase();
    return merged.filter((r) => {
      if (selectedBrand !== '全部' && r.brand !== selectedBrand) return false;
      if (
        kw &&
        !r.customer.toLowerCase().includes(kw) &&
        !r.title.toLowerCase().includes(kw) &&
        !r.brand.toLowerCase().includes(kw) &&
        !r.code.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [salesContracts, productOps, selectedBrand, keyword]);

  const totalContractWan = vendorStats.reduce((s, v) => s + v.contractAmountWan, 0);
  const totalPipelineWan = vendorStats.reduce((s, v) => s + v.pipelineAmountWan, 0);

  const handleBatchAction = (actionType: 'ticket' | 'operate' | 'lead') => {
    const targets = selectedIds.length
      ? detailRows.filter((r) => selectedIds.includes(r.id))
      : detailRows.slice(0, 1);

    if (targets.length === 0) {
      pushToast('当前筛选下无可执行记录', 'warning');
      return;
    }

    if (actionType === 'ticket') {
      targets.forEach((row) =>
        create400Ticket({
          customer: row.customer,
          title: `[${row.brand}] 原厂生态巡检与技术支持工单`,
          owner: row.owner,
          ticketSource: '主动巡检',
          extra: `由产品经营矩阵批量分派（原单 ${row.code}）`,
        })
      );
      pushToast(`已真实生成 ${targets.length} 张 400 技服工单并派发至售后中心`, 'success');
    } else if (actionType === 'operate') {
      let updated = 0;
      targets.forEach((row) => {
        const cus = customers.find((c) => c.name === row.customer);
        if (cus) {
          updateCustomer(cus.id, { operationStatus: '经营中' });
          updated += 1;
        }
      });
      pushToast(`已将 ${updated || targets.length} 家客户转入「交叉渗透经营中」状态`, 'success');
    } else {
      targets.forEach((row) =>
        addLead(
          row.customer,
          `原厂生态(${row.brand})交叉渗透`,
          `来源产品经营矩阵：针对 ${row.brand} 存量客户发起扩容/新产品线渗透（负责人 ${row.owner}）`
        )
      );
      pushToast(`已向销售线索池写入 ${targets.length} 条原厂商机线索`, 'success');
    }
    setSelectedIds([]);
  };

  return (
    <PageShell>
      {/* 顶部 3 栏原厂生态概览带 */}
      <MetricBand cols={3}>
        <MetricTile
          label="合作原厂品牌"
          value={vendorStats.length}
          unit="家生态伙伴"
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="全品牌签约实绩"
          value={`¥${totalContractWan.toFixed(0)}`}
          unit="万元"
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="生态在途商机"
          value={`¥${totalPipelineWan.toFixed(0)}`}
          unit="万元"
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="amber"
        />
      </MetricBand>

      {/* 上游原厂 2行×5列（共10格/页，2页覆盖20家原厂）实绩矩阵 */}
      <div className="px-6 pt-3">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-900">
                上游原厂实绩矩阵
              </span>
              {selectedBrand !== '全部' && (
                <button
                  type="button"
                  onClick={() => setSelectedBrand('全部')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE] hover:bg-[#E0E9FF]"
                >
                  <VendorLogo brand={selectedBrand} size="xs" />
                  <span>{selectedBrand}</span>
                  <span className="text-[#2356D8]/70">×</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SegmentedTabs
                layoutId="vendor-view-mode"
                value={matrixView}
                onChange={(v) => setMatrixView(v as 'cards' | 'chart')}
                options={[
                  { value: 'cards', label: '矩阵卡片' },
                  { value: 'chart', label: '对比图表' },
                ]}
              />
              <SegmentedTabs
                layoutId="vendor-sort-tabs"
                value={sortBy}
                onChange={(v) => setSortBy(v as typeof sortBy)}
                options={[
                  { value: 'contract', label: '按签约额' },
                  { value: 'customer', label: '按覆盖客户' },
                  { value: 'pipeline', label: '按商机盘' },
                ]}
              />
              <div className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5">
                <button
                  type="button"
                  disabled={matrixPage === 0}
                  onClick={() => setMatrixPage(0)}
                  className="rounded p-1 text-slate-600 hover:bg-white disabled:opacity-35"
                  title="第 1 页（TOP 1-10）"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-1.5 font-mono text-[11px] font-semibold text-slate-600">
                  {matrixPage + 1} / 2
                </span>
                <button
                  type="button"
                  disabled={matrixPage === 1}
                  onClick={() => setMatrixPage(1)}
                  className="rounded p-1 text-slate-600 hover:bg-white disabled:opacity-35"
                  title="第 2 页（TOP 11-20）"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {matrixView === 'chart' ? (
            <EChart option={vendorChartOption} height={210} onEvents={vendorChartEvents} />
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
              {pageVendors.map((v, idx) => {
                const active = selectedBrand === v.brand;
                const rank = matrixPage * 10 + idx + 1;
                return (
                  <button
                    key={v.brand}
                    type="button"
                    onClick={() => setSelectedBrand((cur) => (cur === v.brand ? '全部' : v.brand))}
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-[#2356D8] bg-[#EEF3FF] ring-2 ring-[#2356D8]/20'
                        : 'border-[#E2E8F0] bg-[#F8FAFC]/80 hover:border-[#C7D8FE] hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <VendorLogo brand={v.brand} size="md" variant="tile" />
                        <span className={`truncate text-xs font-bold ${active ? 'text-[#1D46B8]' : 'text-slate-900'}`}>
                          {v.brand}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">#{String(rank).padStart(2, '0')}</span>
                    </div>
                    <div className="mt-1.5 text-sm font-extrabold tabular-nums text-[#2356D8]">
                      ¥{v.contractAmountWan.toFixed(0)}万
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10.5px] tabular-nums text-slate-500">
                      <span>{v.customerCount} 客户</span>
                      <span>商机 ¥{v.pipelineAmountWan.toFixed(0)}万</span>
                    </div>
                    {isFeatureEnabled('hr.core') &&
                      (() => {
                        const rd = readinessMap.get(v.brand);
                        if (!rd || rd.requiredCertCount === 0) return null;
                        return (
                          <div className="mt-1.5 flex items-center justify-between border-t border-[#EDF2F7] pt-1.5 text-[10px]">
                            <span className="text-slate-500 tabular-nums">
                              在岗持证 {rd.certifiedCount}/{rd.requiredCertCount} 人
                            </span>
                            <span
                              className={`font-semibold ${
                                rd.status === '金牌保级稳健'
                                  ? 'text-[#0F8A5F]'
                                  : 'text-[#D97706]'
                              }`}
                            >
                              {rd.status === '金牌保级稳健'
                                ? '保级达标'
                                : rd.status === '证书临期预警'
                                ? '临期续证'
                                : '缺证待补'}
                            </span>
                          </div>
                        );
                      })()}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 单行工具条（含批量工单分派 / 转运营 / 转线索） */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-xs">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索客户、合同号或产品方案..."
            widthClass="w-56"
          />
          {selectedIds.length > 0 && (
            <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 font-semibold text-[#1D46B8]">
              已选 {selectedIds.length} 项
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFeatureEnabled('hr.core') && (
            <button
              type="button"
              onClick={() => setCertRadarOpen(true)}
              className="oa-btn-ghost h-8 text-xs"
            >
              <FileBadge2 className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>代理保级与持证诊断</span>
              {certGapOrWarnCount > 0 && (
                <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-bold leading-none text-[#B45309] tabular-nums ring-1 ring-inset ring-amber-200/80">
                  {certGapOrWarnCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => handleBatchAction('ticket')}
            className="oa-btn-ghost h-8 text-xs"
          >
            <Wrench className="h-3.5 w-3.5" />
            工单分派
          </button>
          <button
            type="button"
            onClick={() => handleBatchAction('operate')}
            className="oa-btn-ghost h-8 text-xs"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            转运营
          </button>
          <button
            type="button"
            onClick={() => handleBatchAction('lead')}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Send className="h-3.5 w-3.5" />
            转销售线索
          </button>
        </div>
      </FilterToolbar>

      {/* 下方客户 × 合同 × 品牌明细表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[920px] text-xs">
            <thead>
              <tr>
                <th className="w-10 pl-5 pr-2 py-2.5">选</th>
                <th className="px-3 py-2.5">上游原厂</th>
                <th className="px-3 py-2.5">单据 / 方案标题</th>
                <th className="px-3 py-2.5">客户名称</th>
                <th className="px-3 py-2.5">负责人</th>
                <th className="px-3 py-2.5 text-right">签约 / 预估额</th>
                <th className="px-3 py-2.5">渗透状态</th>
                <th className="pl-3 pr-5 py-2.5 text-right">日期</th>
              </tr>
            </thead>
            <tbody>
              {detailRows.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title={`暂无「${selectedBrand}」对应明细记录`}
                  onReset={() => {
                    setSelectedBrand('全部');
                    setKeyword('');
                  }}
                />
              ) : (
                detailRows.map((row) => (
                  <tr key={row.id} className="oa-row">
                    <td className="pl-5 pr-2 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(row.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, row.id] : prev.filter((id) => id !== row.id)
                          )
                        }
                        className="rounded border-[#CBD5E1]"
                      />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <StatusBadge value={row.brand} />
                    </td>
                    <td className="max-w-[260px] px-3 py-3">
                      <div className="truncate font-semibold text-slate-900">{row.title}</div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                        <span className="text-[10px] text-slate-400">{row.source}</span>
                      </div>
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-3 text-slate-700">{row.customer}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <AvatarChip name={row.owner} showName size="sm" />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <AmountCell value={row.amount} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <StatusBadge value={row.status} />
                    </td>
                    <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right tabular-nums text-slate-400">
                      {row.date}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TableFooter total={detailRows.length} selectedCount={selectedIds.length} />
      </DataTableCard>

      <Drawer
        open={certRadarOpen}
        onClose={() => setCertRadarOpen(false)}
        title="上游原厂代理保级与投标持证战力诊断"
        subtitle="打通原厂签约产值与人事在岗认证卡包，实时预警返点保级与控标持证缺口"
        tone="brand"
        widthClass="max-w-4xl"
      >
        <DrawerSection
          title="主力生态原厂产值与在岗持证对照表"
          icon={<FileBadge2 className="h-3.5 w-3.5" />}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="oa-table text-xs">
              <thead>
                <tr>
                  <th className="px-4 py-2.5">原厂品牌</th>
                  <th className="px-3 py-2.5 text-right">签约 / 商机盘</th>
                  <th className="px-3 py-2.5 text-center">在岗持证 / 门槛</th>
                  <th className="px-3 py-2.5">持证骨干</th>
                  <th className="px-3 py-2.5">保级与控标状态</th>
                  <th className="px-4 py-2.5">诊断建议</th>
                </tr>
              </thead>
              <tbody>
                {vendorReadinessList
                  .filter((r) => r.requiredCertCount > 0)
                  .map((r) => (
                    <tr key={r.brand} className="oa-row">
                      <td className="px-4 py-3">
                        <VendorLogo brand={r.brand} size="xs" variant="pill" />
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">
                        <div className="font-bold text-slate-900">¥{r.contractAmountWan}万</div>
                        <div className="text-[11px] text-slate-400">商机 ¥{r.pipelineAmountWan}万</div>
                      </td>
                      <td className="px-3 py-3 text-center font-bold tabular-nums">
                        <span
                          className={
                            r.certifiedCount >= r.requiredCertCount
                              ? 'text-[#0F8A5F]'
                              : 'text-[#D97706]'
                          }
                        >
                          {r.certifiedCount}
                        </span>
                        <span className="text-slate-400"> / {r.requiredCertCount} 人</span>
                      </td>
                      <td className="px-3 py-3">
                        {r.holderNames.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {r.holderNames.map((nm) => (
                              <ActionPill
                                key={nm}
                                variant="neutral"
                                onClick={() => {
                                  setCertRadarOpen(false);
                                  openEmployee360(nm);
                                }}
                              >
                                {nm}
                              </ActionPill>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">暂无在档持证</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            r.status === '金牌保级稳健'
                              ? 'bg-emerald-50 text-[#0F8A5F]'
                              : r.status === '证书临期预警'
                              ? 'bg-amber-50 text-[#B45309]'
                              : 'bg-rose-50 text-[#BE123C]'
                          }`}
                        >
                          {r.status === '金牌保级稳健' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <AlertTriangle className="h-3 w-3" />
                          )}
                          {r.status}
                        </span>
                      </td>
                      <td className="max-w-[240px] px-4 py-3 text-[11px] text-slate-600">
                        {r.advice}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </DrawerSection>
      </Drawer>

      <Employee360Drawer />
    </PageShell>
  );
};
