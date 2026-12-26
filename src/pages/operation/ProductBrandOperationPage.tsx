import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileBadge2,
  HardDrive,
  Layers,
  RotateCcw,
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
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  SurfaceCard,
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
  batchConvertBrandCustomers,
  buildUpstreamVendorMatrixSnapshot,
  getUpstreamVendorMatrix,
  toNullableNumber,
  type BrandBatchActionType,
  type BrandCustomerDetailItem,
  type BrandDetailSourceType,
  type UpstreamVendorMatrixData,
  type UpstreamVendorName,
  type VendorMatrixSortKey,
} from '@/services/api/operation.api';
import { API_MODE } from '@/services/http';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import { diagnoseVendorCertReadiness } from '@/utils/hrAiEngine';

const SOURCE_BADGE_CLS: Record<BrandDetailSourceType, string> = {
  contract: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/80',
  asset: 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80',
  productOp: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
};

export const ProductBrandOperationPage: React.FC = () => {
  const {
    user,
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

  const hrCoreEnabled = isFeatureEnabled('hr.core');
  const [certRadarOpen, setCertRadarOpen] = useState(false);

  const salesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const productOps = useMemo(() => getVisibleHubRows('productOp'), [getVisibleHubRows]);

  const [selectedBrand, setSelectedBrand] = useState<string>('全部');
  const [sourceType, setSourceType] = useState<'all' | BrandDetailSourceType>('all');
  const [matrixView, setMatrixView] = useState<'cards' | 'chart'>('cards');
  const [matrixPage, setMatrixPage] = useState<0 | 1>(0);
  const [pageDir, setPageDir] = useState<1 | -1>(1);
  const [sortBy, setSortBy] = useState<VendorMatrixSortKey>('contract');
  const [keyword, setKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tableSort, setTableSort] = useState<SortState | null>(null);
  const [submittingAction, setSubmittingAction] = useState<BrandBatchActionType | null>(null);
  const [matrixFailed, setMatrixFailed] = useState(false);
  const [revision, reload] = useState(0);
  const [remoteMatrix, setRemoteMatrix] = useState<UpstreamVendorMatrixData | null>(null);

  // hr.core 被关闭时自动关闭诊断抽屉，确保零报错与无残留状态
  useEffect(() => {
    if (!hrCoreEnabled && certRadarOpen) {
      setCertRadarOpen(false);
    }
  }, [hrCoreEnabled, certRadarOpen]);

  const localMatrix = useMemo(
    () =>
      buildUpstreamVendorMatrixSnapshot(
        {
          sortBy,
          page: matrixPage,
          selectedBrand,
          sourceType,
          keyword,
        },
        {
          salesContracts,
          projects: visibleProjects,
          productOps,
          assets: visibleAssets,
          customers,
        }
      ),
    [
      sortBy,
      matrixPage,
      selectedBrand,
      sourceType,
      keyword,
      salesContracts,
      visibleProjects,
      productOps,
      visibleAssets,
      customers,
    ]
  );

  const fallbackCtxRef = useRef({
    salesContracts,
    projects: visibleProjects,
    productOps,
    assets: visibleAssets,
    customers,
  });
  fallbackCtxRef.current = {
    salesContracts,
    projects: visibleProjects,
    productOps,
    assets: visibleAssets,
    customers,
  };

  // remote 模式下从 /api/v1/operations/vendor-matrix 获取实时聚合数据（严格仅依赖标量筛选与用户身份，杜绝非稳定数组触发循环拉取）
  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteMatrix(null);
      return;
    }
    const controller = new AbortController();
    setMatrixFailed(false);
    getUpstreamVendorMatrix(
      {
        sortBy,
        page: matrixPage,
        selectedBrand,
        sourceType,
        keyword,
      },
      fallbackCtxRef.current,
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteMatrix(res.data);
        } else {
          setMatrixFailed(true);
          setRemoteMatrix(null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) { setRemoteMatrix(null); setMatrixFailed(true); }
      });
    return () => controller.abort();
  }, [sortBy, matrixPage, selectedBrand, sourceType, keyword, user?.id, revision]);

  const matrix = remoteMatrix ?? localMatrix;

  const sortedDetailRows = useMemo(() => {
    const list = [...matrix.detailRows];
    if (!tableSort) return list;
    const factor = tableSort.dir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (tableSort.key === 'amount') {
        return ((toNullableNumber(a.amount) ?? -1) - (toNullableNumber(b.amount) ?? -1)) * factor;
      }
      if (tableSort.key === 'date') {
        return a.date.localeCompare(b.date) * factor;
      }
      if (tableSort.key === 'brand') {
        return a.brand.localeCompare(b.brand, 'zh-CN') * factor;
      }
      if (tableSort.key === 'customer') {
        return a.customer.localeCompare(b.customer, 'zh-CN') * factor;
      }
      return 0;
    });
    return list;
  }, [matrix.detailRows, tableSort]);

  // 切换品牌或筛选条件时清理不可见勾选项
  useEffect(() => {
    const visibleSet = new Set(sortedDetailRows.map((r) => r.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => visibleSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [sortedDetailRows]);

  const totalContractWan = toNullableNumber(matrix.summary.totalContractWan);
  const totalPipelineWan = toNullableNumber(matrix.summary.totalPipelineWan);
  const amountMasked = useMemo(
    () =>
      totalContractWan === null ||
      totalPipelineWan === null ||
      matrix.vendors.some(
        (v) =>
          toNullableNumber(v.contractAmountWan) === null ||
          toNullableNumber(v.pipelineAmountWan) === null
      ),
    [totalContractWan, totalPipelineWan, matrix.vendors]
  );

  // 仅当 hr.core 开启时计算原厂代理保级持证诊断（同步后端门槛并为 TOP-10 青藤云补齐保级口径）
  const vendorReadinessList = useMemo(() => {
    if (!hrCoreEnabled) return [];
    const vendorByBrand = new Map(matrix.vendors.map((v) => [v.brand, v]));
    const base = diagnoseVendorCertReadiness({
      vendorStats: matrix.vendors.map((v) => ({
        brand: v.brand,
        contractAmountWan: toNullableNumber(v.contractAmountWan) ?? 0,
        pipelineAmountWan: toNullableNumber(v.pipelineAmountWan) ?? 0,
        customerCount: v.customerCount,
      })),
      employees: hrEmployees,
    });
    return base.map((item) => {
      const backendReq =
        vendorByBrand.get(item.brand as UpstreamVendorName)?.requiredCertsCount ?? 0;
      const minStrategicReq = item.brand === '青藤云' ? 2 : 0;
      const requiredCertCount = Math.max(item.requiredCertCount, backendReq, minStrategicReq);
      if (requiredCertCount === item.requiredCertCount) return item;
      const status =
        item.certifiedCount < requiredCertCount
          ? ('持证缺口待补' as const)
          : item.expiringCount > 0
          ? ('证书临期预警' as const)
          : ('金牌保级稳健' as const);
      const advice =
        status === '持证缺口待补'
          ? `代理返点与投标建议至少 ${requiredCertCount} 人持证（现 ${item.certifiedCount} 人），需尽快安排补考`
          : status === '证书临期预警'
          ? `在岗持证 ${item.certifiedCount} 人达标，但有 ${item.expiringCount} 张证书 120 天内到期，请及时续证保级`
          : `产值与在岗持证（${item.holderNames.join('、')}）双达标，返点与控标资质稳固`;
      return { ...item, requiredCertCount, status, advice };
    });
  }, [hrCoreEnabled, matrix.vendors, hrEmployees]);

  const readinessMap = useMemo(
    () => new Map(vendorReadinessList.map((r) => [r.brand, r])),
    [vendorReadinessList]
  );

  const pageHasCertRow = useMemo(
    () =>
      hrCoreEnabled &&
      matrix.pageVendors.some((pv) => (readinessMap.get(pv.brand)?.requiredCertCount ?? 0) > 0),
    [hrCoreEnabled, matrix.pageVendors, readinessMap]
  );

  const certGapOrWarnCount = useMemo(
    () =>
      vendorReadinessList.filter(
        (r) => r.status === '证书临期预警' || r.status === '持证缺口待补'
      ).length,
    [vendorReadinessList]
  );

  const maxContractWan = useMemo(
    () => Math.max(1, ...matrix.vendors.map((v) => toNullableNumber(v.contractAmountWan) ?? 0)),
    [matrix.vendors]
  );

  const vendorChartOption: EChartsOption = useMemo(
    () =>
      amountMasked
        ? {
            tooltip: createRichAxisTooltip({
              pointerType: 'shadow',
              valueFormatter: (v) =>
                typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('zh-CN') : '—',
            }),
            legend: {
              bottom: 0,
              itemGap: 18,
              textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted },
            },
            grid: { left: 10, right: 12, top: 18, bottom: 32, containLabel: true },
            xAxis: {
              type: 'category',
              data: matrix.pageVendors.map((v) => v.brand),
              axisLine: { show: false },
              axisLabel: { fontSize: 11, color: '#475569', interval: 0 },
            },
            yAxis: {
              type: 'value',
              axisLabel: { fontSize: 11, color: OA_CHART_COLORS.muted },
              splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
            },
            series: [
              {
                name: '覆盖客户数',
                type: 'bar',
                barMaxWidth: 22,
                barGap: '18%',
                data: matrix.pageVendors.map((v) => ({
                  value: v.customerCount,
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
                name: '在保设备量',
                type: 'bar',
                barMaxWidth: 22,
                data: matrix.pageVendors.map((v) => ({
                  value: v.assetCount,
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
          }
        : {
            tooltip: createRichAxisTooltip({
              unit: '万',
              pointerType: 'shadow',
              valueFormatter: (v) =>
                typeof v === 'number' && Number.isFinite(v)
                  ? `¥${v.toLocaleString('zh-CN')}万`
                  : '权限脱敏',
            }),
            legend: {
              bottom: 0,
              itemGap: 18,
              textStyle: { fontSize: 11.5, color: OA_CHART_COLORS.muted },
            },
            grid: { left: 10, right: 12, top: 18, bottom: 32, containLabel: true },
            xAxis: {
              type: 'category',
              data: matrix.pageVendors.map((v) => v.brand),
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
                name: '生效合同',
                type: 'bar',
                barMaxWidth: 22,
                barGap: '18%',
                data: matrix.pageVendors.map((v) => ({
                  value: toNullableNumber(v.contractAmountWan) ?? 0,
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
                name: '在途商机',
                type: 'bar',
                barMaxWidth: 22,
                data: matrix.pageVendors.map((v) => ({
                  value: toNullableNumber(v.pipelineAmountWan) ?? 0,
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
          },
    [amountMasked, matrix.pageVendors, selectedBrand]
  );

  const vendorChartEvents = useMemo(
    () => ({
      click: (params: unknown) => {
        const name = (params as { name?: string })?.name;
        if (name) {
          setSelectedBrand((cur) => (cur === name ? '全部' : name));
        }
      },
    }),
    []
  );

  const handlePageSwitch = (nextPage: 0 | 1) => {
    if (nextPage === matrixPage) return;
    setPageDir(nextPage > matrixPage ? 1 : -1);
    setMatrixPage(nextPage);
  };

  const allVisibleSelected =
    sortedDetailRows.length > 0 &&
    sortedDetailRows.every((r) => selectedIds.includes(r.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(sortedDetailRows.map((r) => r.id));
    }
  };

  const handleBatchAction = async (actionType: BrandBatchActionType) => {
    if (submittingAction) return;
    const targets: BrandCustomerDetailItem[] = selectedIds.length
      ? sortedDetailRows.filter((r) => selectedIds.includes(r.id))
      : [];

    if (targets.length === 0) {
      pushToast('请先勾选下方客户或设备明细后再执行批量操作', 'warning');
      return;
    }

    setSubmittingAction(actionType);
    try {
      const res = await batchConvertBrandCustomers({
        actionType,
        operator: user?.name || '',
        operatorId: user?.id,
        items: targets.map((t) => ({
          id: t.id,
          code: t.code,
          brand: t.brand,
          customer: t.customer,
          title: t.title,
          owner: t.owner,
          snCode: t.snCode,
          sourceType: t.sourceType,
        })),
      });

      if (res.data.duplicateInFlight) {
        pushToast(res.data.message, 'info');
        return;
      }

      if (API_MODE === 'remote') {
        if (res.source !== 'remote') {
          pushToast('提交未确认，请保留选择并重试', 'warning');
          return;
        }
        pushToast(`已处理 ${res.data.processedCount} 条记录`, 'success');
        setSelectedIds([]);
        reload(n => n + 1);
        return;
      }

      if (actionType === 'ticket') {
        targets.forEach((row) =>
          create400Ticket({
            customer: row.customer,
            title: `[${row.brand}] 原厂设备巡检与技术支持`,
            snCode: row.snCode,
            owner: row.owner,
            ticketSource: '主动巡检',
            extra: `关联单号 ${row.code}${row.snCode ? ` · SN ${row.snCode}` : ''}`,
          })
        );
        if (targets.length > 1) {
          pushToast(`已派发 ${targets.length} 张 400 巡检工单`, 'success');
        }
      } else if (actionType === 'operate') {
        const seenCustomerIds = new Set<string>();
        let updated = 0;
        targets.forEach((row) => {
          const cus = customers.find((c) => c.name === row.customer);
          if (cus && !seenCustomerIds.has(cus.id)) {
            seenCustomerIds.add(cus.id);
            updateCustomer(cus.id, { operationStatus: '经营中' });
            updated += 1;
          }
        });
        pushToast(`已将 ${updated || targets.length} 家客户转入经营跟进`, 'success');
      } else {
        targets.forEach((row) =>
          addLead(
            row.customer,
            `${row.brand}生态拓展`,
            `关联 ${row.brand}（${row.code}${row.snCode ? ` · SN:${row.snCode}` : ''}），负责人 ${row.owner}`
          )
        );
        if (targets.length > 1) {
          pushToast(`已生成 ${targets.length} 条销售线索`, 'success');
        }
      }

      setSelectedIds([]);
    } finally {
      setSubmittingAction(null);
    }
  };

  const contractDetailRows = useMemo(
    () => sortedDetailRows.filter((r) => r.sourceType === 'contract'),
    [sortedDetailRows]
  );

  const hasMaskedContractDetail = useMemo(
    () => contractDetailRows.some((r) => toNullableNumber(r.amount) === null),
    [contractDetailRows]
  );

  const filteredContractAmount = useMemo(
    () => contractDetailRows.reduce((s, r) => s + (toNullableNumber(r.amount) ?? 0), 0),
    [contractDetailRows]
  );

  const filteredDeviceQty = useMemo(
    () =>
      sortedDetailRows
        .filter((r) => r.sourceType === 'asset')
        .reduce((s, r) => s + (r.qty || 0), 0),
    [sortedDetailRows]
  );

  const hasDetailFilter =
    selectedBrand !== '全部' || sourceType !== 'all' || keyword.trim() !== '';

  if (API_MODE === 'remote' && !remoteMatrix) {
    return <PageShell>
      <div className="flex items-center justify-center gap-3 py-12 text-sm text-slate-600" role="status">
        {matrixFailed ? '原厂矩阵加载失败' : '正在读取原厂矩阵'}
        {matrixFailed && <button className="oa-btn-ghost" onClick={() => reload(n => n+1)}>重新加载</button>}
      </div>
    </PageShell>;
  }

  return (
    <PageShell>
      {/* 顶部 4 栏原厂生态核心指标带 */}
      <MetricBand cols={4}>
        <MetricTile
          label="合作上游原厂"
          value={matrix.summary.totalVendors}
          unit={`家 · 活跃 ${matrix.summary.activeVendors} 家`}
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="生效合同总额"
          value={totalContractWan !== null ? `¥${totalContractWan.toFixed(1)}` : '—'}
          unit={totalContractWan !== null ? '万元' : '权限脱敏'}
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="在途商机盘"
          value={totalPipelineWan !== null ? `¥${totalPipelineWan.toFixed(1)}` : '—'}
          unit={totalPipelineWan !== null ? '万元' : '权限脱敏'}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="amber"
        />
        <MetricTile
          label="在保设备规模"
          value={matrix.summary.totalAssetQty}
          unit={`台 · ${matrix.summary.totalCustomers} 客户`}
          icon={<HardDrive className="h-3.5 w-3.5" />}
          tone="teal"
        />
      </MetricBand>

      {/* 上半区：2×10 可翻页 20 家上游原厂实时销量矩阵 */}
      <div className="px-4 pt-1 lg:px-6">
        <SurfaceCard
          title="上游原厂销量矩阵"
          badge={
            selectedBrand === '全部'
              ? `第 ${matrixPage + 1}/2 页 · 20 家`
              : `已筛 ${selectedBrand}`
          }
          noPadding
          extra={
            <div className="flex flex-wrap items-center gap-2">
              {selectedBrand !== '全部' && (
                <button
                  type="button"
                  onClick={() => setSelectedBrand('全部')}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#E0E9FF]"
                >
                  <VendorLogo brand={selectedBrand} size="xs" />
                  <span>{selectedBrand}</span>
                  <span className="text-[#2356D8]/70">×</span>
                </button>
              )}

              <SegmentedTabs
                layoutId="vendor-view-mode"
                value={matrixView}
                onChange={(v) => setMatrixView(v as 'cards' | 'chart')}
                options={[
                  { value: 'cards', label: '矩阵' },
                  { value: 'chart', label: '图表' },
                ]}
              />

              <SegmentedTabs
                layoutId="vendor-sort-tabs"
                value={sortBy}
                onChange={(v) => setSortBy(v as VendorMatrixSortKey)}
                options={[
                  { value: 'contract', label: '签约额' },
                  { value: 'pipeline', label: '商机盘' },
                  { value: 'customer', label: '客户数' },
                  { value: 'asset', label: '设备量' },
                ]}
              />

              <div className="inline-flex items-center gap-0.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5">
                <button
                  type="button"
                  disabled={matrixPage === 0}
                  onClick={() => handlePageSwitch(0)}
                  className="rounded-md p-1 text-slate-600 transition hover:bg-white hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="上一页"
                  title="第 1 页（TOP 1-10）"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[44px] text-center font-mono text-[11px] font-semibold tabular-nums text-slate-600">
                  {matrixPage + 1} / 2
                </span>
                <button
                  type="button"
                  disabled={matrixPage === 1}
                  onClick={() => handlePageSwitch(1)}
                  className="rounded-md p-1 text-slate-600 transition hover:bg-white hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="下一页"
                  title="第 2 页（TOP 11-20）"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          }
        >
          {matrixView === 'chart' ? (
            <div className="p-4">
              <EChart option={vendorChartOption} height={220} onEvents={vendorChartEvents} />
            </div>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`vendor-page-${matrixPage}-${sortBy}`}
                initial={{ opacity: 0, x: pageDir * 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: pageDir * -16 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="grid grid-cols-2 gap-px bg-[#EDF2F7] sm:grid-cols-3 lg:grid-cols-5"
              >
                {matrix.pageVendors.map((v, idx) => {
                  const active = selectedBrand === v.brand;
                  const rank = matrixPage * 10 + idx + 1;
                  const contractWan = toNullableNumber(v.contractAmountWan);
                  const pipelineWan = toNullableNumber(v.pipelineAmountWan);
                  const barPct =
                    contractWan !== null && contractWan > 0
                      ? Math.max(8, Math.min(100, Math.round((contractWan / maxContractWan) * 100)))
                      : 0;
                  const rd = hrCoreEnabled ? readinessMap.get(v.brand) : undefined;
                  const certBadge =
                    rd && rd.requiredCertCount > 0
                      ? rd.status === '金牌保级稳健'
                        ? {
                            label: '保级达标',
                            cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
                          }
                        : rd.status === '证书临期预警'
                        ? {
                            label: '临期续证',
                            cls: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
                          }
                        : rd.certifiedCount === 0
                        ? {
                            label: '待补证',
                            cls: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
                          }
                        : {
                            label: '缺证待补',
                            cls: 'bg-rose-50 text-[#BE123C] ring-rose-200/80',
                          }
                      : null;

                  return (
                    <button
                      key={v.brand}
                      type="button"
                      onClick={() =>
                        setSelectedBrand((cur) => (cur === v.brand ? '全部' : v.brand))
                      }
                      className={`group relative flex flex-col justify-between p-3.5 text-left transition-colors ${
                        active
                          ? 'z-10 bg-[#EEF3FF]/75 ring-2 ring-inset ring-[#2356D8]'
                          : 'bg-white hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <VendorLogo brand={v.brand} size="md" variant="tile" />
                            <span
                              className={`truncate text-xs font-bold ${
                                active
                                  ? 'text-[#1D46B8]'
                                  : 'text-slate-900 group-hover:text-[#2356D8]'
                              }`}
                            >
                              {v.brand}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                            #{String(rank).padStart(2, '0')}
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-baseline justify-between gap-1">
                          <span
                            className={`leading-none tabular-nums ${
                              contractWan === null
                                ? 'text-[12.5px] font-medium text-slate-400'
                                : contractWan > 0
                                ? 'text-[15px] font-bold text-[#2356D8]'
                                : 'text-[15px] font-bold text-slate-400'
                            }`}
                          >
                            {contractWan !== null ? `¥${contractWan.toFixed(1)}万` : '权限脱敏'}
                          </span>
                          <span className="text-[10.5px] tabular-nums text-slate-400">
                            {v.contractCount} 合同
                          </span>
                        </div>

                        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              active ? 'bg-[#2356D8]' : 'bg-[#2356D8]/75'
                            }`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-1 text-[10.5px] tabular-nums text-slate-500">
                          <span>
                            {v.customerCount} 客户 · {v.assetCount} 台
                          </span>
                          <span className="text-slate-600">
                            {pipelineWan !== null ? `商机 ¥${pipelineWan.toFixed(0)}万` : '商机 —'}
                          </span>
                        </div>
                      </div>

                      {hrCoreEnabled && rd && rd.requiredCertCount > 0 && certBadge ? (
                        <div className="mt-2 flex items-center justify-between border-t border-[#EDF2F7] pt-1.5 text-[10.5px]">
                          <span className="tabular-nums text-slate-500">
                            持证 {rd.certifiedCount}/{rd.requiredCertCount}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-inset ${certBadge.cls}`}
                          >
                            {certBadge.label}
                          </span>
                        </div>
                      ) : pageHasCertRow ? (
                        <div className="mt-2 flex items-center justify-between border-t border-[#EDF2F7] pt-1.5 text-[10.5px]">
                          <span className="tabular-nums text-slate-400">生态合作</span>
                          <span className="inline-flex items-center rounded-full bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium leading-none text-slate-500 ring-1 ring-inset ring-slate-200/80">
                            常规
                          </span>
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          )}
        </SurfaceCard>
      </div>

      {/* 中间单行筛选与批量动作工具条 */}
      <FilterToolbar className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FilterPillGroup
            layoutId="brand-source-pills"
            value={sourceType}
            onChange={(v) => setSourceType(v as 'all' | BrandDetailSourceType)}
            options={[
              { value: 'all', label: '全部明细', count: matrix.sourceCounts.all },
              { value: 'contract', label: '生效合同', count: matrix.sourceCounts.contract },
              { value: 'asset', label: '在保设备', count: matrix.sourceCounts.asset },
              { value: 'productOp', label: '生态跟进', count: matrix.sourceCounts.productOp },
            ]}
          />
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜客户、SN 或合同号"
            widthClass="w-60"
          />
          {hasDetailFilter && (
            <button
              type="button"
              onClick={() => {
                setSelectedBrand('全部');
                setSourceType('all');
                setKeyword('');
              }}
              className="oa-btn-ghost h-[30px] px-2 text-xs"
              title="清空筛选"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hrCoreEnabled && (
            <button
              type="button"
              onClick={() => setCertRadarOpen(true)}
              className="oa-btn-ghost h-8 text-xs"
            >
              <FileBadge2 className="h-3.5 w-3.5 text-[#2356D8]" />
              <span>代理保级诊断</span>
              {certGapOrWarnCount > 0 && (
                <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                  {certGapOrWarnCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            disabled={submittingAction !== null}
            onClick={() => handleBatchAction('ticket')}
            className="oa-btn-ghost h-8 text-xs"
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>派 400 巡检{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
          </button>
          <button
            type="button"
            disabled={submittingAction !== null}
            onClick={() => handleBatchAction('operate')}
            className="oa-btn-ghost h-8 text-xs"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
            <span>转客户运营{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
          </button>
          <button
            type="button"
            disabled={submittingAction !== null}
            onClick={() => handleBatchAction('lead')}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Send className="h-3.5 w-3.5" />
            <span>转销售线索{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
          </button>
        </div>
      </FilterToolbar>

      {/* 下半区：客户 × 合同 × 设备明细表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[980px] text-xs">
            <thead>
              <tr>
                <th className="w-10 py-2.5 pl-5 pr-2">
                  <input
                    type="checkbox"
                    aria-label="全选当前列表"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#2356D8]"
                  />
                </th>
                <SortableTh
                  label="上游原厂"
                  sortKey="brand"
                  sortState={tableSort}
                  onSort={(k) => setTableSort((prev) => cycleSort(prev, k))}
                  className="px-3"
                />
                <th className="px-3 py-2.5">产品 / 设备与单据明细</th>
                <SortableTh
                  label="客户名称"
                  sortKey="customer"
                  sortState={tableSort}
                  onSort={(k) => setTableSort((prev) => cycleSort(prev, k))}
                  className="px-3"
                />
                <th className="px-3 py-2.5">来源</th>
                <th className="px-3 py-2.5">负责人</th>
                <SortableTh
                  label="金额 / 规模"
                  sortKey="amount"
                  sortState={tableSort}
                  onSort={(k) => setTableSort((prev) => cycleSort(prev, k))}
                  align="right"
                  className="px-3"
                />
                <th className="px-3 py-2.5">状态</th>
                <SortableTh
                  label="日期 / 到期日"
                  sortKey="date"
                  sortState={tableSort}
                  onSort={(k) => setTableSort((prev) => cycleSort(prev, k))}
                  align="right"
                  className="pl-3 pr-5"
                />
              </tr>
            </thead>
            <tbody>
              {sortedDetailRows.length === 0 ? (
                <TableEmptyState
                  colSpan={9}
                  title={
                    selectedBrand === '全部'
                      ? '暂无匹配的客户与设备明细'
                      : `暂无「${selectedBrand}」对应客户与设备明细`
                  }
                  onReset={() => {
                    setSelectedBrand('全部');
                    setSourceType('all');
                    setKeyword('');
                  }}
                />
              ) : (
                sortedDetailRows.map((row) => {
                  const checked = selectedIds.includes(row.id);
                  return (
                    <tr
                      key={row.id}
                      onClick={() =>
                        setSelectedIds((prev) =>
                          prev.includes(row.id)
                            ? prev.filter((id) => id !== row.id)
                            : [...prev, row.id]
                        )
                      }
                      className={`oa-row cursor-pointer ${checked ? 'oa-row-selected' : ''}`}
                    >
                      <td className="py-3 pl-5 pr-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={`选择 ${row.title}`}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, row.id]
                                : prev.filter((id) => id !== row.id)
                            )
                          }
                          className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#2356D8]"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <VendorLogo brand={row.brand} size="xs" variant="pill" />
                      </td>
                      <td className="max-w-[300px] px-3 py-3">
                        <div className="truncate font-semibold text-slate-900" title={row.title}>
                          {row.title}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <CodeChip
                            value={row.code}
                            onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                          />
                          {row.snCode && (
                            <span className="inline-flex items-center gap-1 text-[10.5px] text-slate-400">
                              <span>SN</span>
                              <CodeChip
                                value={row.snCode}
                                onCopied={(v) => pushToast(`已复制 SN ${v}`, 'info')}
                              />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[210px] truncate px-3 py-3 text-slate-700" title={row.customer}>
                        {row.customer}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${SOURCE_BADGE_CLS[row.sourceType]}`}
                        >
                          {row.sourceLabel}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <AvatarChip name={row.owner} showName size="sm" />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">
                        {row.sourceType === 'contract' && toNullableNumber(row.amount) === null ? (
                          <span className="text-slate-400">权限脱敏</span>
                        ) : (toNullableNumber(row.amount) ?? 0) > 0 ? (
                          <AmountCell value={toNullableNumber(row.amount)} />
                        ) : row.qty ? (
                          <span className="font-semibold tabular-nums text-slate-700">
                            {row.qty} 台
                          </span>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge value={row.status} />
                      </td>
                      <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right tabular-nums text-slate-500">
                        {row.date}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={sortedDetailRows.length}
          selectedCount={selectedIds.length}
          summaryMetrics={[
            {
              label: '筛选合同额',
              value:
                amountMasked || hasMaskedContractDetail
                  ? '权限脱敏'
                  : `¥${(filteredContractAmount / 10000).toFixed(1)}万`,
              tone: 'brand',
            },
            {
              label: '筛选设备量',
              value: `${filteredDeviceQty} 台`,
              tone: 'emerald',
            },
          ]}
        />
      </DataTableCard>

      {/* 原厂代理保级与持证诊断抽屉（hr.core 关闭时自动隐藏） */}
      {hrCoreEnabled && (
        <>
          <Drawer
            open={certRadarOpen}
            onClose={() => setCertRadarOpen(false)}
            title="原厂代理保级与持证诊断"
            tone="brand"
            widthClass="max-w-4xl"
          >
            <DrawerSection
              title="主力原厂产值与在岗持证对照"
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
                      <th className="px-3 py-2.5">持证人员</th>
                      <th className="px-3 py-2.5">保级状态</th>
                      <th className="px-4 py-2.5">处理建议</th>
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
                            {amountMasked ? (
                              <>
                                <div className="font-semibold text-slate-400">—</div>
                                <div className="text-[11px] text-slate-400">权限脱敏</div>
                              </>
                            ) : (
                              <>
                                <div className="font-bold text-slate-900">
                                  ¥{(toNullableNumber(r.contractAmountWan) ?? 0).toFixed(1)}万
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  商机 ¥{(toNullableNumber(r.pipelineAmountWan) ?? 0).toFixed(1)}万
                                </div>
                              </>
                            )}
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
        </>
      )}
    </PageShell>
  );
};
