import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileBadge2,
  Flame,
  HardDrive,
  Layers,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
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
import { VendorRebateAndCreditDrawer } from '@/components/operation/VendorRebateAndCreditDrawer';
import { useViewport } from '@/hooks/useViewport';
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
  normalizeUpstreamBrand,
  toNullableNumber,
  type BrandBatchActionType,
  type BrandCustomerDetailItem,
  type BrandDetailSourceType,
  type UpstreamVendorMatrixData,
  type UpstreamVendorName,
  type VendorMatrixSortKey,
} from '@/services/api/operation.api';
import { API_MODE } from '@/services/http';
import {
  formatWanAmount,
  getRebateProgressPct,
  getVendorRebateOverview,
  isRebateSprintBrand,
  type VendorRebateOverviewItem,
} from '@/services/api/vendorRebate.api';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import { diagnoseVendorCertReadiness } from '@/utils/hrAiEngine';

const SOURCE_BADGE_CLS: Record<BrandDetailSourceType, string> = {
  contract: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]/80',
  asset: 'bg-cyan-50 text-[#0E7490] ring-cyan-200/80',
  productOp: 'bg-indigo-50 text-[#3730A3] ring-indigo-200/80',
};

export const ProductBrandOperationPage: React.FC = () => {
  const { isMobile } = useViewport();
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
    hasPermission,
    pushToast,
  } = useOAStore();
  const { employees: hrEmployees, openEmployee360 } = useHRStore();

  const hrCoreEnabled = isFeatureEnabled('hr.core');
  const canUnmaskAmount = hasPermission('field:unmaskAmount');
  const [certRadarOpen, setCertRadarOpen] = useState(false);
  const [rebateDrawerOpen, setRebateDrawerOpen] = useState(false);
  const [rebateOverview, setRebateOverview] = useState<VendorRebateOverviewItem[]>([]);
  const [rebateSeq, setRebateSeq] = useState(0);
  const [activeVendorBrand, setActiveVendorBrand] = useState<string | null>(null);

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
  const [updatingMatrix, setUpdatingMatrix] = useState(false);
  const [matrixFailed, setMatrixFailed] = useState(false);
  const [revision, reload] = useState(0);
  const [remoteMatrix, setRemoteMatrix] = useState<UpstreamVendorMatrixData | null>(null);

  // hr.core 被关闭时自动关闭诊断抽屉，确保零报错与无残留状态
  useEffect(() => {
    if (!hrCoreEnabled && certRadarOpen) {
      setCertRadarOpen(false);
    }
  }, [hrCoreEnabled, certRadarOpen]);

  useEffect(() => {
    const controller = new AbortController();
    void getVendorRebateOverview('2026-Annual', {
      masked: !canUnmaskAmount,
      signal: controller.signal,
    })
      .then((items) => {
        if (!controller.signal.aborted) setRebateOverview(items);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [canUnmaskAmount, user?.id, rebateSeq]);

  const rebateByBrand = useMemo(() => {
    const map = new Map<string, VendorRebateOverviewItem>();
    for (const item of rebateOverview) {
      map.set(normalizeUpstreamBrand(item.brand), item);
    }
    return map;
  }, [rebateOverview]);

  const sprintBrandCount = useMemo(
    () => rebateOverview.filter((item) => isRebateSprintBrand(item)).length,
    [rebateOverview]
  );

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
    setUpdatingMatrix(true);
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
      })
      .finally(() => {
        if (!controller.signal.aborted) setUpdatingMatrix(false);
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
            tooltip: {
              ...createRichAxisTooltip({
                pointerType: 'shadow',
                valueFormatter: (v) =>
                  typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('zh-CN') : '—',
              }),
              confine: true,
            },
            legend: {
              type: isMobile ? 'scroll' : 'plain',
              bottom: 0,
              itemGap: isMobile ? 12 : 18,
              textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: OA_CHART_COLORS.muted },
            },
            grid: {
              left: isMobile ? 4 : 10,
              right: isMobile ? 8 : 12,
              top: isMobile ? 14 : 18,
              bottom: isMobile ? 34 : 32,
              containLabel: true,
            },
            xAxis: {
              type: 'category',
              data: matrix.pageVendors.map((v) => v.brand),
              axisLine: { show: false },
              axisLabel: {
                fontSize: isMobile ? 10 : 11,
                color: '#475569',
                interval: 0,
                rotate: isMobile ? 34 : 0,
              },
            },
            yAxis: {
              type: 'value',
              axisLabel: { fontSize: isMobile ? 10 : 11, color: OA_CHART_COLORS.muted },
              splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
            },
            series: [
              {
                name: '覆盖客户数',
                type: 'bar',
                barMaxWidth: isMobile ? 14 : 22,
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
                barMaxWidth: isMobile ? 14 : 22,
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
            tooltip: {
              ...createRichAxisTooltip({
                unit: '万',
                pointerType: 'shadow',
                valueFormatter: (v) =>
                  typeof v === 'number' && Number.isFinite(v)
                    ? `¥${v.toLocaleString('zh-CN')}万`
                    : '权限脱敏',
              }),
              confine: true,
            },
            legend: {
              type: isMobile ? 'scroll' : 'plain',
              bottom: 0,
              itemGap: isMobile ? 12 : 18,
              textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: OA_CHART_COLORS.muted },
            },
            grid: {
              left: isMobile ? 4 : 10,
              right: isMobile ? 8 : 12,
              top: isMobile ? 14 : 18,
              bottom: isMobile ? 34 : 32,
              containLabel: true,
            },
            xAxis: {
              type: 'category',
              data: matrix.pageVendors.map((v) => v.brand),
              axisLine: { show: false },
              axisLabel: {
                fontSize: isMobile ? 10 : 11,
                color: '#475569',
                interval: 0,
                rotate: isMobile ? 34 : 0,
              },
            },
            yAxis: {
              type: 'value',
              axisLabel: {
                formatter: '{value}万',
                fontSize: isMobile ? 10 : 11,
                color: OA_CHART_COLORS.muted,
              },
              splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
            },
            series: [
              {
                name: '生效合同',
                type: 'bar',
                barMaxWidth: isMobile ? 14 : 22,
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
                barMaxWidth: isMobile ? 14 : 22,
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
    [amountMasked, matrix.pageVendors, selectedBrand, isMobile]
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

  const activeVendorMetric = useMemo(
    () =>
      activeVendorBrand
        ? matrix.vendors.find((v) => v.brand === activeVendorBrand) || null
        : null,
    [activeVendorBrand, matrix.vendors]
  );

  const activeVendorRank = useMemo(() => {
    if (!activeVendorBrand) return 0;
    const idx = matrix.vendors.findIndex((v) => v.brand === activeVendorBrand);
    return idx >= 0 ? idx + 1 : 0;
  }, [activeVendorBrand, matrix.vendors]);

  const activeVendorReadiness = useMemo(
    () => (activeVendorBrand && hrCoreEnabled ? readinessMap.get(activeVendorBrand) || null : null),
    [activeVendorBrand, hrCoreEnabled, readinessMap]
  );

  const activeVendorDetailRows = useMemo(() => {
    if (!activeVendorBrand) return [];
    const fromCurrent = matrix.detailRows.filter((r) => r.brand === activeVendorBrand);
    if (fromCurrent.length > 0 || API_MODE === 'remote') return fromCurrent;
    return localMatrix.detailRows.filter((r) => r.brand === activeVendorBrand);
  }, [activeVendorBrand, matrix.detailRows, localMatrix.detailRows]);

  const certificationRows = vendorReadinessList.filter((row) => row.requiredCertCount > 0);
  const resetDetails = () => {
    setSelectedBrand('全部');
    setSourceType('all');
    setKeyword('');
  };
  if (API_MODE === 'remote' && !remoteMatrix) {
    return <PageShell>
      <div className="flex items-center justify-center gap-3 py-12 text-sm text-slate-600" role="status">
        {matrixFailed ? '原厂矩阵加载失败' : '正在读取原厂矩阵'}
        {matrixFailed && <button type="button" className="oa-btn-ghost" onClick={() => reload(n => n+1)}>重新加载</button>}
      </div>
    </PageShell>;
  }

  return (
    <PageShell>
      {/* 顶部 4 栏原厂生态核心指标带（手机/平板竖屏 2×2 紧凑矩阵） */}
      <MetricBand cols={4} className="[&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4">
        <MetricTile
          label="合作上游原厂"
          value={matrix.summary.totalVendors}
          unit="家"
          subLabel={`活跃合作 ${matrix.summary.activeVendors} 家`}
          icon={<Layers className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="生效合同总额"
          value={
            totalContractWan !== null
              ? `¥${totalContractWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`
              : '—'
          }
          unit={totalContractWan !== null ? '万' : undefined}
          subLabel={totalContractWan !== null ? '累计生效签约' : '金额已隐藏'}
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone="emerald"
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="在途商机盘"
          value={
            totalPipelineWan !== null
              ? `¥${totalPipelineWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`
              : '—'
          }
          unit={totalPipelineWan !== null ? '万' : undefined}
          subLabel={totalPipelineWan !== null ? '当前跟进商机' : '金额已隐藏'}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="amber"
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="在保设备规模"
          value={matrix.summary.totalAssetQty}
          unit="台"
          subLabel={`覆盖 ${matrix.summary.totalCustomers} 家客户`}
          icon={<HardDrive className="h-3.5 w-3.5" />}
          tone="teal"
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
      </MetricBand>

      {/* 上半区：2×10 可翻页 20 家上游原厂实时销量矩阵 */}
      <div className="px-3.5 pt-1 sm:px-4 lg:px-6">
        <SurfaceCard
          title="上游原厂销量矩阵"
          badge={`共 ${matrix.summary.totalVendors} 家`}
          noPadding
          extra={
            <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 sm:gap-2">
              {selectedBrand !== '全部' && (
                <button
                  type="button"
                  aria-label={`清除原厂筛选 ${selectedBrand}`}
                  onClick={() => setSelectedBrand('全部')}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE] transition hover:bg-[#E0E9FF]"
                >
                  <VendorLogo brand={selectedBrand} size="xs" />
                  <span>{selectedBrand}</span>
                  <X className="h-3 w-3 text-[#2356D8]" />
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
                className="!flex-nowrap"
              />

              <div className="hidden lg:block">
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
                  className="!flex-nowrap"
                />
              </div>

              <div className="hidden items-center gap-0.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 lg:inline-flex">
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
                <span className="min-w-[40px] text-center font-mono text-[11px] font-semibold tabular-nums text-slate-600 sm:min-w-[44px]">
                  {matrixPage + 1} / 2
                </span>
                <button
                  type="button"
                  disabled={matrixPage === 1 || matrix.summary.totalVendors <= 10}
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
          {/* 手机与平板竖屏：排序切换 + 翻页器并入同一紧凑行（零空洞三层头） */}
          <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3 py-2 lg:hidden">
            <div className="min-w-0 flex-1 overflow-x-auto no-scrollbar">
              <SegmentedTabs
                layoutId="vendor-sort-tabs-compact"
                value={sortBy}
                onChange={(v) => setSortBy(v as VendorMatrixSortKey)}
                options={[
                  { value: 'contract', label: '签约额' },
                  { value: 'pipeline', label: '商机盘' },
                  { value: 'customer', label: '客户数' },
                  { value: 'asset', label: '设备量' },
                ]}
                className="!flex-nowrap w-max"
              />
            </div>
            <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[#E2E8F0] bg-white p-0.5">
              <button
                type="button"
                disabled={matrixPage === 0}
                onClick={() => handlePageSwitch(0)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition hover:bg-[#F3F6FA] hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-35"
                aria-label="上一页"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[34px] text-center font-mono text-[11px] font-semibold tabular-nums text-slate-600">
                {matrixPage + 1}/2
              </span>
              <button
                type="button"
                disabled={matrixPage === 1 || matrix.summary.totalVendors <= 10}
                onClick={() => handlePageSwitch(1)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-600 transition hover:bg-[#F3F6FA] hover:text-[#2356D8] disabled:cursor-not-allowed disabled:opacity-35"
                aria-label="下一页"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {matrix.pageVendors.length === 0 ? (
            <div role="status" className="flex flex-col items-center gap-3 px-4 py-10 text-xs text-slate-500">
              {updatingMatrix ? '正在加载原厂数据' : '本页暂无原厂数据'}
              {matrixPage === 1 && (
                <button type="button" onClick={() => handlePageSwitch(0)} className="oa-btn-subtle min-h-8">返回第一页</button>
              )}
            </div>
          ) : matrixView === 'chart' ? (
            <div className="p-3.5 sm:p-4">
              <EChart
                option={vendorChartOption}
                height={isMobile ? 235 : 220}
                dotGrid
                onEvents={vendorChartEvents}
              />
            </div>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`vendor-page-${matrixPage}-${sortBy}`}
                initial={{ opacity: 0, x: pageDir * 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: pageDir * -16 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="grid grid-cols-2 gap-px bg-[#EDF2F7] md:grid-cols-4 lg:grid-cols-5"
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
                  const rebateItem = rebateByBrand.get(normalizeUpstreamBrand(v.brand));
                  const rebateSprint = rebateItem ? isRebateSprintBrand(rebateItem) : false;
                  const rebatePct = rebateItem ? getRebateProgressPct(rebateItem) : 0;
                  const rebateMasked = Boolean(rebateItem?.masked) || !canUnmaskAmount;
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
                      aria-pressed={isMobile ? undefined : active}
                      aria-haspopup={isMobile ? 'dialog' : undefined}
                      title={isMobile ? `查看${v.brand}详情` : active ? `取消筛选${v.brand}` : `筛选${v.brand}明细`}
                      onClick={() => {
                        if (isMobile) {
                          setActiveVendorBrand(v.brand);
                        } else {
                          setSelectedBrand((cur) => (cur === v.brand ? '全部' : v.brand));
                        }
                      }}
                      className={`group relative flex min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#2356D8] flex-col justify-between p-3 text-left transition-colors lg:p-2.5 xl:p-3.5 ${
                        active
                          ? 'z-10 bg-[#EEF3FF]/75 ring-2 ring-inset ring-[#2356D8]'
                          : 'bg-white hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1.5 xl:gap-2">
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
                                ? 'text-[12px] font-medium text-slate-400'
                                : contractWan > 0
                                ? 'text-[14px] font-bold text-[#2356D8] xl:text-[15px]'
                                : 'text-[14px] font-bold text-slate-400 xl:text-[15px]'
                            }`}
                          >
                            {contractWan !== null
                              ? `¥${contractWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万`
                              : '金额已隐藏'}
                          </span>
                          <span className="shrink-0 text-[10px] tabular-nums text-slate-400 sm:text-[10.5px]">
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

                        <div className="mt-2 flex items-center justify-between gap-1 text-[10px] tabular-nums text-slate-500 xl:text-[10.5px]">
                          <span className="truncate">
                            {v.customerCount} 客 · {v.assetCount} 台
                          </span>
                          <span className="shrink-0 text-slate-600">
                            {pipelineWan !== null ? `商机 ¥${pipelineWan.toFixed(0)}万` : '—'}
                          </span>
                        </div>
                      </div>

                      {hrCoreEnabled && rd && rd.requiredCertCount > 0 && certBadge ? (
                        <div className="mt-2 flex items-center justify-between gap-1 border-t border-[#EDF2F7] pt-2 text-[10.5px]">
                          <span className="truncate tabular-nums text-slate-500">
                            持证 {rd.certifiedCount}/{rd.requiredCertCount}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-[3px] text-[10px] font-semibold leading-[1.2] ring-1 ring-inset ${certBadge.cls}`}
                          >
                            {certBadge.label}
                          </span>
                        </div>
                      ) : pageHasCertRow ? (
                        <div className="mt-2 flex items-center justify-between border-t border-[#EDF2F7] pt-2 text-[10.5px]">
                          <span className="tabular-nums text-slate-400">生态合作</span>
                          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-slate-50 px-2 py-[3px] text-[10px] font-medium leading-[1.2] text-slate-500 ring-1 ring-inset ring-slate-200/80">
                            常规
                          </span>
                        </div>
                      ) : null}

                      {rebateItem && (
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-[#EDF2F7] pt-1.5 text-[10px] tabular-nums">
                          {rebateMasked ? (
                            <>
                              <span className="truncate text-slate-500">返点进度 {rebatePct}%</span>
                              {rebateSprint && (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-50 px-1.5 py-[2px] font-semibold text-[#B45309]">
                                  <Flame className="h-2.5 w-2.5" />冲刺
                                </span>
                              )}
                            </>
                          ) : rebateSprint ? (
                            <>
                              <span className="inline-flex min-w-0 items-center gap-0.5 truncate font-semibold text-[#B45309]">
                                <Flame className="h-2.5 w-2.5 shrink-0" />
                                差 ¥{formatWanAmount(rebateItem.nextTierGapAmount)}万升档
                              </span>
                              <span className="shrink-0 font-semibold text-[#0F8A5F]">
                                +¥{formatWanAmount(rebateItem.nextTierExtraGain)}万
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="truncate text-slate-500">
                                返点 {rebateItem.currentTierPct}%
                              </span>
                              <span className="shrink-0 font-medium text-[#2356D8]">
                                估 ¥{formatWanAmount(rebateItem.estimatedRebateAmount)}万
                              </span>
                            </>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}

                {/* 平板竖屏 4 列布局收尾平衡格（10 家 = 4+4+2 + 翻页切页卡，消除空白死角） */}
                <button
                  type="button"
                  disabled={matrix.summary.totalVendors <= 10 && matrixPage === 0}
                  onClick={() => handlePageSwitch(matrixPage === 0 ? 1 : 0)}
                  className="col-span-2 hidden flex-col items-center justify-center gap-1.5 bg-[#FAFBFD] p-4 text-center transition hover:bg-[#EEF3FF]/60 md:flex lg:hidden"
                >
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D46B8]">
                    {matrixPage === 0 ? (
                      <>
                        <span>查看第 11–20 名原厂</span>
                        <ChevronRight className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        <ChevronLeft className="h-3.5 w-3.5" />
                        <span>返回前 10 名原厂</span>
                      </>
                    )}
                  </span>
                  <span className="text-[11px] tabular-nums text-slate-400">
                    共 {matrix.summary.totalVendors} 家原厂
                  </span>
                </button>
              </motion.div>
            </AnimatePresence>
          )}
        </SurfaceCard>
      </div>

      {/* 中间筛选与批量动作工具条（手机自适应双行+横滑，桌面保持单行） */}
      <FilterToolbar className="mt-4">
        {/* 手机端紧凑工具条 */}
        <div className="space-y-2 md:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜客户、SN 或合同号"
              widthClass="w-full"
              className="min-w-[144px] flex-1"
            />
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setRebateDrawerOpen(true)}
              className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs"
            >
              <Award className="h-3.5 w-3.5 text-[#D97706]" />
              <span>返点</span>
              {sprintBrandCount > 0 && (
                <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                  {sprintBrandCount}
                </span>
              )}
            </button>
            {hrCoreEnabled && (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setCertRadarOpen(true)}
                className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs"
              >
                <FileBadge2 className="h-3.5 w-3.5 text-[#2356D8]" />
                <span>保级</span>
                {certGapOrWarnCount > 0 && (
                  <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                    {certGapOrWarnCount}
                  </span>
                )}
              </button>
            )}
            {hasDetailFilter && (
              <button
                type="button"
                  onClick={resetDetails}
                className="oa-btn-ghost h-9 shrink-0 px-2 text-xs"
                title="清空筛选"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="-mx-1 overflow-x-auto px-1 no-scrollbar">
            <FilterPillGroup
              layoutId="brand-source-pills-mobile"
              value={sourceType}
              onChange={(v) => setSourceType(v as 'all' | BrandDetailSourceType)}
              className="!flex-nowrap w-max"
              options={[
                { value: 'all', label: '全部明细', count: matrix.sourceCounts.all },
                { value: 'contract', label: '生效合同', count: matrix.sourceCounts.contract },
                { value: 'asset', label: '在保设备', count: matrix.sourceCounts.asset },
                { value: 'productOp', label: '生态跟进', count: matrix.sourceCounts.productOp },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-busy={submittingAction === 'ticket'}
              title={selectedIds.length ? undefined : '请先勾选客户或设备'}
              disabled={submittingAction !== null}
              onClick={() => handleBatchAction('ticket')}
              className="oa-btn-ghost h-8 shrink-0 px-2.5 text-[11.5px]"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>{submittingAction === 'ticket' ? '处理中' : '派 400 巡检'}{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
            </button>
            <button
              type="button"
              aria-busy={submittingAction === 'operate'}
              title={selectedIds.length ? undefined : '请先勾选客户或设备'}
              disabled={submittingAction !== null}
              onClick={() => handleBatchAction('operate')}
              className="oa-btn-ghost h-8 shrink-0 px-2.5 text-[11.5px]"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              <span>{submittingAction === 'operate' ? '处理中' : '转客户运营'}{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
            </button>
            <button
              type="button"
              aria-busy={submittingAction === 'lead'}
              title={selectedIds.length ? undefined : '请先勾选客户或设备'}
              disabled={submittingAction !== null}
              onClick={() => handleBatchAction('lead')}
              className="oa-btn-brand h-8 shrink-0 px-3 text-[11.5px]"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{submittingAction === 'lead' ? '处理中' : '转销售线索'}{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
            </button>
          </div>
        </div>

        {/* 平板两行左右齐平 / 桌面单行完整工具条 */}
        <div className="hidden flex-col gap-2 md:flex xl:flex-row xl:flex-wrap xl:items-center xl:justify-between">
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 xl:w-auto">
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
              widthClass="w-full xl:w-56"
              className="min-w-[168px] flex-1 xl:flex-none"
            />
            {hasDetailFilter && (
              <button
                type="button"
                  onClick={resetDetails}
                className="oa-btn-ghost h-[30px] shrink-0 px-2 text-xs"
                title="清空筛选"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex w-full min-w-0 flex-wrap items-center gap-2 xl:w-auto">
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setRebateDrawerOpen(true)}
              className="oa-btn-ghost h-8 shrink-0 text-xs"
            >
              <Award className="h-3.5 w-3.5 text-[#D97706]" />
              <span>原厂返点与授信</span>
              {sprintBrandCount > 0 && (
                <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                  {sprintBrandCount}
                </span>
              )}
            </button>
            {hrCoreEnabled && (
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setCertRadarOpen(true)}
                className="oa-btn-ghost h-8 shrink-0 text-xs"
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
              aria-busy={submittingAction === 'ticket'}
              title={selectedIds.length ? undefined : '请先勾选客户或设备'}
              disabled={submittingAction !== null}
              onClick={() => handleBatchAction('ticket')}
              className="oa-btn-ghost h-8 shrink-0 text-xs"
            >
              <Wrench className="h-3.5 w-3.5" />
              <span>{submittingAction === 'ticket' ? '处理中' : '派 400 巡检'}{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
            </button>
            <button
              type="button"
              aria-busy={submittingAction === 'operate'}
              title={selectedIds.length ? undefined : '请先勾选客户或设备'}
              disabled={submittingAction !== null}
              onClick={() => handleBatchAction('operate')}
              className="oa-btn-ghost h-8 shrink-0 text-xs"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              <span>{submittingAction === 'operate' ? '处理中' : '转客户运营'}{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
            </button>
            <button
              type="button"
              aria-busy={submittingAction === 'lead'}
              title={selectedIds.length ? undefined : '请先勾选客户或设备'}
              disabled={submittingAction !== null}
              onClick={() => handleBatchAction('lead')}
              className="ml-auto inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] bg-[#2356D8] px-3.5 text-xs font-semibold text-white transition hover:bg-[#1B44B0] disabled:opacity-45 xl:ml-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{submittingAction === 'lead' ? '处理中' : '转销售线索'}{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 下半区：客户 × 合同 × 设备明细（手机端精工卡片流 + 平板列分层 + 桌面全量表） */}
      <DataTableCard>
        {sortedDetailRows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-3.5 py-2 text-xs md:hidden">
            <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-slate-700">
              <input type="checkbox" checked={allVisibleSelected} onChange={toggleSelectAll}
                ref={(el) => { if (el) el.indeterminate = !!selectedIds.length && !allVisibleSelected; }}
                className="h-4 w-4 rounded border-[#CBD5E1] accent-[#2356D8]" />
              全选当前列表
            </label>
            <span role="status" className="tabular-nums text-slate-500">已选 {selectedIds.length} / {sortedDetailRows.length}</span>
          </div>
        )}
        {/* 手机端（<768px）精工商业卡片流 */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {sortedDetailRows.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-slate-400">
              <div>
                {selectedBrand === '全部'
                  ? '暂无匹配的客户与设备明细'
                  : `暂无「${selectedBrand}」对应客户与设备明细`}
              </div>
              {hasDetailFilter && (
                <button
                  type="button"
                  onClick={resetDetails}
                  className="oa-btn-ghost mt-3 h-8 px-3 text-xs"
                >
                  清空筛选
                </button>
              )}
            </div>
          ) : (
            isMobile && sortedDetailRows.map((row) => {
              const checked = selectedIds.includes(row.id);
              return (
                <div
                  key={row.id}
                  onClick={() =>
                    setSelectedIds((prev) =>
                      prev.includes(row.id)
                        ? prev.filter((id) => id !== row.id)
                        : [...prev, row.id]
                    )
                  }
                  className={`px-3.5 py-3 text-xs transition-colors ${
                    checked ? 'bg-[#EEF3FF]/45' : 'bg-white active:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        aria-label={`选择 ${row.title}`}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked
                              ? [...prev, row.id]
                              : prev.filter((id) => id !== row.id)
                          )
                        }
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#CBD5E1] accent-[#2356D8]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="line-clamp-2 text-[13px] font-semibold leading-snug text-slate-900">
                          {row.title}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <VendorLogo brand={row.brand} size="xs" variant="pill" />
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${SOURCE_BADGE_CLS[row.sourceType]}`}
                          >
                            {row.sourceLabel}
                          </span>
                          <CodeChip
                            value={row.code}
                            onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0">
                      <StatusBadge value={row.status} />
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 tabular-nums">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-slate-700">{row.customer}</div>
                      {row.snCode && (
                        <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
                          SN {row.snCode}
                        </div>
                      )}
                    </div>
                    <div className="shrink-0 text-right">
                      {row.sourceType === 'contract' && toNullableNumber(row.amount) === null ? (
                        <span className="text-[11px] text-slate-400">金额已隐藏</span>
                      ) : (toNullableNumber(row.amount) ?? 0) > 0 ? (
                        <AmountCell value={toNullableNumber(row.amount)} tone="brand" />
                      ) : row.qty ? (
                        <span className="font-semibold text-slate-800">{row.qty} 台</span>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                    <AvatarChip name={row.owner} showName size="sm" />
                    <span className="tabular-nums text-slate-400">{row.date}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 平板列分层 & 桌面全量表 */}
        <div className="hidden overflow-x-auto md:block">
          <table className="oa-table w-full lg:min-w-[920px] text-xs">
            <thead>
              <tr>
                <th className="w-10 py-2.5 pl-4 pr-2 lg:pl-5">
                  <input
                    type="checkbox"
                    aria-label="全选当前列表"
                    disabled={!sortedDetailRows.length}
                    ref={(el) => { if (el) el.indeterminate = !!selectedIds.length && !allVisibleSelected; }}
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
                  className="px-2.5 lg:px-3"
                />
                <th className="whitespace-nowrap px-2.5 py-2.5 lg:px-3">产品 / 设备与单据明细</th>
                <SortableTh
                  label="客户名称"
                  sortKey="customer"
                  sortState={tableSort}
                  onSort={(k) => setTableSort((prev) => cycleSort(prev, k))}
                  className="px-2.5 lg:px-3"
                />
                <th className="hidden whitespace-nowrap px-3 py-2.5 lg:table-cell">来源</th>
                <th className="hidden whitespace-nowrap px-3 py-2.5 lg:table-cell">负责人</th>
                <SortableTh
                  label="金额 / 规模"
                  sortKey="amount"
                  sortState={tableSort}
                  onSort={(k) => setTableSort((prev) => cycleSort(prev, k))}
                  align="right"
                  className="px-2.5 lg:px-3"
                />
                <th className="whitespace-nowrap px-2.5 py-2.5 lg:px-3">状态</th>
                <SortableTh
                  label="日期 / 到期日"
                  sortKey="date"
                  sortState={tableSort}
                  onSort={(k) => setTableSort((prev) => cycleSort(prev, k))}
                  align="right"
                  className="pl-2.5 pr-4 lg:pl-3 lg:pr-5"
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
                    onReset={hasDetailFilter ? resetDetails : undefined}
                />
              ) : (
                !isMobile && sortedDetailRows.map((row) => {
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
                      <td className="py-3 pl-4 pr-2 lg:pl-5" onClick={(e) => e.stopPropagation()}>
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
                      <td className="whitespace-nowrap px-2.5 py-3 lg:px-3">
                        <VendorLogo brand={row.brand} size="xs" variant="pill" />
                      </td>
                      <td className="max-w-[220px] px-2.5 py-3 lg:max-w-[300px] lg:px-3">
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
                      <td className="max-w-[160px] truncate px-2.5 py-3 text-slate-700 lg:max-w-[240px] lg:px-3" title={row.customer}>
                        {row.customer}
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 lg:table-cell">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${SOURCE_BADGE_CLS[row.sourceType]}`}
                        >
                          {row.sourceLabel}
                        </span>
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 lg:table-cell">
                        <AvatarChip name={row.owner} showName size="sm" />
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-3 text-right lg:px-3">
                        {row.sourceType === 'contract' && toNullableNumber(row.amount) === null ? (
                          <span className="text-slate-400">金额已隐藏</span>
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
                      <td className="whitespace-nowrap px-2.5 py-3 lg:px-3">
                        <StatusBadge value={row.status} />
                      </td>
                      <td className="whitespace-nowrap py-3 pl-2.5 pr-4 text-right tabular-nums text-slate-500 lg:pl-3 lg:pr-5">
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
                  ? '金额已隐藏'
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

      {/* 单原厂全宽生态诊断抽屉（手机端点击 2×10 品牌卡直达；单层扁平 2×2 指标，零嵌套卡片） */}
      <Drawer
        open={Boolean(activeVendorMetric)}
        onClose={() => setActiveVendorBrand(null)}
        title={activeVendorMetric ? `${activeVendorMetric.brand} · 生态诊断` : ''}
        subtitle={
          activeVendorMetric
            ? `${activeVendorMetric.contractCount} 份生效合同 · 覆盖 ${activeVendorMetric.customerCount} 家客户`
            : ''
        }
        badge={
          activeVendorMetric ? (
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
              TOP #{String(activeVendorRank).padStart(2, '0')}
            </span>
          ) : undefined
        }
        tone={
          activeVendorReadiness?.status === '持证缺口待补'
            ? 'rose'
            : activeVendorReadiness?.status === '证书临期预警'
            ? 'amber'
            : 'brand'
        }
        widthClass="max-w-xl"
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
        footer={
          activeVendorMetric ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              {hrCoreEnabled && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => {
                    setActiveVendorBrand(null);
                    setCertRadarOpen(true);
                  }}
                  className="oa-btn-ghost h-9 shrink-0 px-3 text-xs sm:h-8"
                >
                  <FileBadge2 className="h-3.5 w-3.5 text-[#2356D8]" />
                  全量保级
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const target = activeVendorMetric.brand;
                  setSelectedBrand((cur) => (cur === target ? '全部' : target));
                  setActiveVendorBrand(null);
                }}
                className="ml-auto inline-flex h-9 flex-1 items-center justify-center break-words rounded-[9px] bg-[#2356D8] px-3.5 text-xs font-semibold text-white transition hover:bg-[#1B44B0] sm:h-8 sm:flex-none"
              >
                {selectedBrand === activeVendorMetric.brand
                  ? '取消明细筛选'
                  : `筛选「${activeVendorMetric.brand}」明细`}
              </button>
            </div>
          ) : null
        }
      >
        {activeVendorMetric && (() => {
          const contractWan = toNullableNumber(activeVendorMetric.contractAmountWan);
          const pipelineWan = toNullableNumber(activeVendorMetric.pipelineAmountWan);
          const barPct =
            contractWan !== null && contractWan > 0
              ? Math.max(8, Math.min(100, Math.round((contractWan / maxContractWan) * 100)))
              : 0;
          return (
            <div className="space-y-3.5 text-xs">
              <DrawerSection
                title="产值与覆盖概况"
                icon={<VendorLogo brand={activeVendorMetric.brand} size="xs" />}
                tone="brand"
              >
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 tabular-nums">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">生效合同总额</div>
                    <div className="mt-0.5 text-[16px] font-bold text-[#2356D8]">
                      {contractWan !== null ? `¥${contractWan.toFixed(1)}万` : '金额已隐藏'}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400">在途商机盘</div>
                    <div className="mt-0.5 text-[16px] font-bold text-[#0F8A5F]">
                      {pipelineWan !== null ? `¥${pipelineWan.toFixed(1)}万` : '金额已隐藏'}
                    </div>
                  </div>
                  <div className="min-w-0 border-t border-[#EDF2F7] pt-2.5">
                    <div className="text-[11px] text-slate-400">覆盖客户 / 合同</div>
                    <div className="mt-0.5 font-semibold text-slate-800">
                      {activeVendorMetric.customerCount} 家 · {activeVendorMetric.contractCount} 份
                    </div>
                  </div>
                  <div className="min-w-0 border-t border-[#EDF2F7] pt-2.5">
                    <div className="text-[11px] text-slate-400">在保设备规模</div>
                    <div className="mt-0.5 font-semibold text-slate-800">
                      {activeVendorMetric.assetCount} 台
                    </div>
                  </div>
                </div>
                <div className="mt-3 border-t border-[#EDF2F7] pt-2.5">
                  <div className="flex items-center justify-between text-[11px] tabular-nums text-slate-500">
                    <span>相对榜首产值占比</span>
                    <span className="font-semibold text-[#2356D8]">{barPct}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                    <div
                      className="h-full rounded-full bg-[#2356D8] transition-all duration-300"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              </DrawerSection>

              {hrCoreEnabled && activeVendorReadiness && activeVendorReadiness.requiredCertCount > 0 && (
                <DrawerSection
                  title="代理保级与持证状态"
                  icon={<FileBadge2 className="h-3.5 w-3.5" />}
                  tone={
                    activeVendorReadiness.status === '金牌保级稳健'
                      ? 'emerald'
                      : activeVendorReadiness.status === '证书临期预警'
                      ? 'amber'
                      : 'rose'
                  }
                  badge={
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-[3px] text-[10.5px] font-semibold leading-[1.2] ${
                        activeVendorReadiness.status === '金牌保级稳健'
                          ? 'bg-emerald-50 text-[#0F8A5F]'
                          : activeVendorReadiness.status === '证书临期预警'
                          ? 'bg-amber-50 text-[#B45309]'
                          : 'bg-rose-50 text-[#BE123C]'
                      }`}
                    >
                      {activeVendorReadiness.status === '金牌保级稳健' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {activeVendorReadiness.status}
                    </span>
                  }
                >
                  <div className="divide-y divide-[#EDF2F7]">
                    <div className="flex items-center justify-between pb-2.5 tabular-nums">
                      <span className="text-slate-500">在岗持证 / 保级门槛</span>
                      <span className="text-sm font-bold">
                        <span
                          className={
                            activeVendorReadiness.certifiedCount >=
                            activeVendorReadiness.requiredCertCount
                              ? 'text-[#0F8A5F]'
                              : 'text-[#D97706]'
                          }
                        >
                          {activeVendorReadiness.certifiedCount}
                        </span>
                        <span className="text-slate-400">
                          {' '}
                          / {activeVendorReadiness.requiredCertCount} 人
                        </span>
                      </span>
                    </div>

                    <div className="py-2.5">
                      <div className="mb-1.5 text-[11px] font-medium text-slate-500">在档持证工程师</div>
                      {activeVendorReadiness.holderNames.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {activeVendorReadiness.holderNames.map((nm) => (
                            <button
                              key={nm}
                              type="button"
                              onClick={() => {
                                setActiveVendorBrand(null);
                                openEmployee360(nm);
                              }}
                              className="inline-flex min-h-8 items-center rounded-md border border-[#DCE3EE] bg-[#F8FAFC] px-2.5 text-[11.5px] font-medium text-slate-700 transition hover:border-[#93B4FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                            >
                              {nm}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">暂无在档持证人员</span>
                      )}
                    </div>

                    <p className="pt-2.5 text-[11.5px] leading-relaxed text-slate-600">
                      {activeVendorReadiness.advice}
                    </p>
                  </div>
                </DrawerSection>
              )}

              <DrawerSection
                title="关联客户与设备明细"
                icon={<HardDrive className="h-3.5 w-3.5" />}
                tone="cyan"
                badge={
                  <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
                    {activeVendorDetailRows.length} 条
                  </span>
                }
                noPadding
              >
                {activeVendorDetailRows.length === 0 ? (
                  <div className="px-4 py-8 text-center text-slate-400">
                    当前暂无该原厂客户与设备记录
                  </div>
                ) : (
                  <div className="divide-y divide-[#EDF2F7]">
                    {activeVendorDetailRows.slice(0, 8).map((item) => (
                      <div key={item.id} className="px-3.5 py-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 break-words font-semibold text-slate-900">
                            {item.title}
                          </div>
                          <StatusBadge value={item.status} />
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                          <span className="truncate">{item.customer}</span>
                          <span className="shrink-0 font-semibold text-[#2356D8]">
                            {item.sourceType === 'contract' && toNullableNumber(item.amount) === null
                              ? '脱敏'
                              : (toNullableNumber(item.amount) ?? 0) > 0
                              ? `¥${((toNullableNumber(item.amount) ?? 0) / 10000).toFixed(1)}万`
                              : item.qty
                              ? `${item.qty} 台`
                              : item.date}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </DrawerSection>
            </div>
          );
        })()}
      </Drawer>

      {/* 原厂代理保级与持证诊断抽屉（hr.core 关闭时自动隐藏） */}
      {hrCoreEnabled && (
        <>
          <Drawer
            open={certRadarOpen}
            onClose={() => setCertRadarOpen(false)}
            title="原厂代理保级与持证诊断"
            tone="brand"
            widthClass="max-w-4xl"
            bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
          >
            <DrawerSection
              title="主力原厂产值与在岗持证对照"
              icon={<FileBadge2 className="h-3.5 w-3.5" />}
              noPadding
            >
              {/* 手机端诊断单列卡片流（与单原厂诊断抽屉一致的极简扁平视觉语言） */}
              {certificationRows.length === 0 && (
                <div role="status" className="px-4 py-10 text-center text-xs text-slate-500">暂无需要保级的原厂</div>
              )}
              <div className="divide-y divide-[#EDF2F7] md:hidden">
              {certificationRows.map((r) => (
                    <div key={r.brand} className="space-y-2.5 px-3.5 py-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <VendorLogo brand={r.brand} size="sm" showName />
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[3px] text-[10.5px] font-semibold leading-[1.2] ${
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
                      </div>

                      <div className="grid grid-cols-2 gap-2 border-t border-[#EDF2F7] pt-2 tabular-nums">
                        <div>
                          <div className="text-[10.5px] text-slate-400">签约 / 商机盘</div>
                          <div className="mt-0.5 font-bold text-slate-900">
                            {amountMasked
                              ? '金额已隐藏'
                              : `¥${(toNullableNumber(r.contractAmountWan) ?? 0).toFixed(1)}万 / ¥${(toNullableNumber(r.pipelineAmountWan) ?? 0).toFixed(0)}万`}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[10.5px] text-slate-400">在岗持证 / 门槛</div>
                          <div className="mt-0.5 font-bold">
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
                          </div>
                        </div>
                      </div>

                      <div className="flex items-start gap-2">
                        <span className="shrink-0 pt-0.5 text-[11px] text-slate-400">持证：</span>
                        {r.holderNames.length > 0 ? (
                          <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                            {r.holderNames.map((nm) => (
                              <button
                                key={nm}
                                type="button"
                                onClick={() => {
                                  setCertRadarOpen(false);
                                  openEmployee360(nm);
                                }}
                                className="inline-flex min-h-8 items-center rounded-md border border-[#DCE3EE] bg-[#F8FAFC] px-2 text-[11px] font-medium text-slate-700 transition hover:border-[#93B4FD] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                              >
                                {nm}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span className="pt-0.5 text-slate-400">暂无在档持证</span>
                        )}
                      </div>

                      <p className="text-[11px] leading-relaxed text-slate-600">{r.advice}</p>
                    </div>
                  ))}
              </div>

              {/* 平板与桌面诊断完整表 */}
              <div role="region" tabIndex={0} aria-label="原厂保级诊断表" className={certificationRows.length ? 'hidden overflow-x-auto md:block' : 'hidden'}>
                <table className="oa-table min-w-[700px] text-xs">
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
                  {certificationRows.map((r) => (
                        <tr key={r.brand} className="oa-row">
                          <td className="px-4 py-3">
                            <VendorLogo brand={r.brand} size="xs" variant="pill" />
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">
                            {amountMasked ? (
                              <>
                                <div className="font-semibold text-slate-400">—</div>
                                <div className="text-[11px] text-slate-400">金额已隐藏</div>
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

      <VendorRebateAndCreditDrawer
        open={rebateDrawerOpen}
        onClose={() => setRebateDrawerOpen(false)}
        initialBrand={selectedBrand !== '全部' ? selectedBrand : undefined}
        canUnmaskAmount={canUnmaskAmount}
        onDataChanged={() => setRebateSeq((n) => n + 1)}
      />
    </PageShell>
  );
};
