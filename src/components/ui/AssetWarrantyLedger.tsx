import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileText,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { CategoryBar } from '@/components/ui/DataVizKit';
import { CodeChip, TableFooter } from '@/components/ui/TableKit';
import { useViewport } from '@/hooks/useViewport';
import {
  computeWarrantyTrack,
  parseDateMs,
  type AssetWarrantyStatus,
} from '@/services/api/assetChannel.api';
import { getTodayStr } from '@/utils/date';

export interface AssetLedgerItem {
  id: string;
  customerName: string;
  brand: string;
  productName: string;
  spec: string;
  snCode: string;
  gatewayId?: string;
  qty: number;
  serviceStart?: string;
  serviceEnd: string;
  contractCode?: string;
  contractName?: string;
  remark?: string;
  status: string;
}

export interface AssetContractSubGroup {
  contractCode: string;
  contractName?: string;
  items: AssetLedgerItem[];
  totalQty: number;
}

export interface AssetCompanyGroup {
  key: string;
  customerName: string;
  brands: string[];
  contracts: AssetContractSubGroup[];
  itemCount: number;
  totalQty: number;
  earliestEnd: string;
  earliestRemainDays?: number | null;
  worstStatus: string;
  expiringCount?: number;
  expiredCount?: number;
}

interface AssetWarrantyLedgerProps {
  groups: AssetCompanyGroup[];
  totalCount: number;
  totalUnfilteredCount?: number;
  allAssets: AssetLedgerItem[];
  autoExpand?: boolean;
  activeBrand?: string;
  onSelectBrand?: (brand: string) => void;
  activeStatus?: '全部' | AssetWarrantyStatus;
  onSelectStatus?: (status: '全部' | AssetWarrantyStatus) => void;
  highlightedAssetId?: string | null;
  focusCustomerName?: string | null;
  onClearFilters?: () => void;
  onRenewAsset?: (asset: AssetLedgerItem) => void;
}

const TRACK_STYLE = {
  emerald: {
    bar: 'bg-[#0F8A5F]',
    pill: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
  },
  amber: {
    bar: 'bg-[#D97706]',
    pill: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
  },
  rose: {
    bar: 'bg-[#DC2626]',
    pill: 'bg-rose-50 text-[#DC2626] ring-rose-200/80',
  },
};

const STATUS_DISPLAY_LABEL: Record<AssetWarrantyStatus, string> = {
  在使用: '在保',
  即将过保: '90天临期',
  已过保: '已过保',
};

export const AssetWarrantyLedger: React.FC<AssetWarrantyLedgerProps> = ({
  groups,
  totalCount,
  totalUnfilteredCount,
  allAssets,
  autoExpand = false,
  activeBrand = '全部',
  onSelectBrand,
  activeStatus = '全部',
  onSelectStatus,
  highlightedAssetId = null,
  focusCustomerName = null,
  onClearFilters,
  onRenewAsset,
}) => {
  const { isMobile } = useViewport();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const todayMs = useMemo(() => parseDateMs(getTodayStr()) ?? Date.now(), []);

  // 搜索/SN 命中或筛选变化时自动展开所有命中客户分组，确保设备明细直接可见
  useEffect(() => {
    if (autoExpand && groups.length > 0) {
      setCollapsed({});
    }
  }, [autoExpand, groups]);

  // SN 反查定位时自动展开对应客户公司分组并平滑滚动至设备行
  useEffect(() => {
    if (focusCustomerName) {
      setCollapsed((prev) => (prev[focusCustomerName] ? { ...prev, [focusCustomerName]: false } : prev));
    }
  }, [focusCustomerName]);

  useEffect(() => {
    if (!highlightedAssetId) return;
    const timer = window.setTimeout(() => {
      const node = rowRefs.current[highlightedAssetId];
      node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [highlightedAssetId, groups]);

  const healthCounts = useMemo(() => {
    let active = 0;
    let soon = 0;
    let expired = 0;
    allAssets.forEach((a) => {
      const track = computeWarrantyTrack(
        a.serviceStart,
        a.serviceEnd,
        a.status as AssetWarrantyStatus,
        todayMs
      );
      if (track.status === '已过保') expired += 1;
      else if (track.status === '即将过保') soon += 1;
      else active += 1;
    });
    return { active, soon, expired };
  }, [allAssets, todayMs]);

  const healthSegments = useMemo(
    () => [
      { label: '在保运行', value: healthCounts.active, color: '#0F8A5F' },
      { label: '90天临期', value: healthCounts.soon, color: '#D97706' },
      { label: '已过保', value: healthCounts.expired, color: '#DC2626' },
    ],
    [healthCounts]
  );

  const allCollapsed = useMemo(
    () => groups.length > 0 && groups.every((g) => Boolean(collapsed[g.key])),
    [collapsed, groups]
  );

  const toggleAll = () => {
    if (allCollapsed) {
      setCollapsed({});
    } else {
      const next: Record<string, boolean> = {};
      groups.forEach((g) => {
        next[g.key] = true;
      });
      setCollapsed(next);
    }
  };

  const totalDevicesInView = useMemo(
    () => groups.reduce((sum, g) => sum + g.totalQty, 0),
    [groups]
  );

  return (
    <div className="mx-3 mb-6 space-y-3 sm:mx-4 lg:mx-6">
      {/* 维保健康分布条（精简去重：仅保留总项数与可视化分布条，零重复数字） */}
      {allAssets.length > 0 && (
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:px-5 sm:py-3">
          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800">维保健康分布</span>
            <span className="text-[11px] font-medium tabular-nums text-slate-400">
              共 {allAssets.length} 项
            </span>
          </div>
          <CategoryBar segments={healthSegments} height={7} unit=" 项" />
        </div>
      )}

      {/* 一级折叠维度：客户公司 → 展开合同清单与原厂设备维保明细 */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-3.5 py-2.5 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70">
              <HardDrive className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-[13px] font-semibold text-slate-900">客户资产维保清单</h2>
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70">
              {groups.length} 家客户 · {totalDevicesInView} 台
            </span>
            {activeBrand !== '全部' && onSelectBrand && (
              <button
                type="button"
                onClick={() => onSelectBrand('全部')}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD] transition hover:bg-[#EEF3FF]"
              >
                <VendorLogo brand={activeBrand} size="xs" />
                <span>{activeBrand}</span>
                <span className="text-slate-400">×</span>
              </button>
            )}
            {activeStatus !== '全部' && onSelectStatus && (
              <button
                type="button"
                onClick={() => onSelectStatus('全部')}
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200 transition hover:bg-amber-100"
              >
                <span>{STATUS_DISPLAY_LABEL[activeStatus]}</span>
                <span className="text-amber-600">×</span>
              </button>
            )}
          </div>

          {groups.length > 0 && (
            <button
              type="button"
              aria-expanded={!allCollapsed}
              onClick={toggleAll}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-[11px] font-medium text-slate-600 transition hover:border-[#BAC6D8] hover:bg-[#F8FAFC] hover:text-slate-900 sm:h-7"
            >
              {allCollapsed ? (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                  <span>展开全部</span>
                </>
              ) : (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                  <span>收起全部</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* 手机端（<768px）：手风琴聚合卡片流（客户汇总头 → 合同分区 → 设备维保行） */}
        {isMobile ? (
          <div>
            {groups.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-slate-400">
                <span>未匹配到客户资产记录</span>
                {onClearFilters && (
                  <button
                    type="button"
                    onClick={onClearFilters}
                    className="oa-btn-subtle h-8 px-3.5 text-xs"
                  >
                    重置筛选条件
                  </button>
                )}
              </div>
            ) : (
              groups.map((group) => {
                const isCollapsed = Boolean(collapsed[group.key]);
                return (
                  <div key={group.key} className="border-b border-[#E2E8F0] last:border-b-0">
                    {/* 客户手风琴汇总头 */}
                    <div
                      role="button"
                      aria-expanded={!isCollapsed}
                      tabIndex={0}
                      onClick={() =>
                        setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                      }
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget || e.repeat || e.nativeEvent.isComposing) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }));
                        }
                      }}
                      className="cursor-pointer bg-[#F3F6FA]/85 px-3.5 py-3 text-left transition-colors active:bg-[#EAF0F8]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <ChevronRight
                            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${
                              isCollapsed ? '' : 'rotate-90 text-[#2356D8]'
                            }`}
                          />
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white text-[#2356D8] ring-1 ring-inset ring-[#DCE3EE]">
                            <Building2 className="h-3.5 w-3.5" />
                          </span>
                          <span className="truncate text-[13.5px] font-bold text-slate-900">
                            {group.customerName}
                          </span>
                        </div>
                        <div className="shrink-0">
                          <StatusBadge value={group.worstStatus} />
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pl-6 text-[11px] tabular-nums text-slate-500">
                        <span>
                          {group.contracts.length} 份合同 · {group.itemCount} 项 ·{' '}
                          <strong className="font-semibold text-slate-700">{group.totalQty} 台</strong>
                        </span>
                        <span>
                          最早到期 <strong className="font-semibold text-slate-700">{group.earliestEnd}</strong>
                        </span>
                      </div>

                      {group.brands.length > 0 && (
                        <div
                          className="mt-2 flex flex-nowrap items-center gap-1.5 overflow-x-auto pl-6 no-scrollbar"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {group.brands.map((b) => {
                            const selected = activeBrand === b;
                            return (
                              <button
                                key={b}
                                type="button"
                                aria-pressed={selected}
                                disabled={!onSelectBrand}
                                onClick={() => onSelectBrand?.(selected ? '全部' : b)}
                                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-medium transition ${
                                  selected
                                    ? 'bg-[#2356D8] text-white shadow-sm'
                                    : 'bg-white text-slate-700 ring-1 ring-inset ring-[#DCE3EE]'
                                }`}
                              >
                                <VendorLogo brand={b} size="xs" />
                                <span>{b}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* 展开内容：合同维度子组 + 设备明细行 */}
                    <AnimatePresence initial={false}>
                      {!isCollapsed && (
                        <motion.div
                          initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
                          animate={{
                            height: 'auto',
                            opacity: 1,
                            transitionEnd: { overflow: 'visible' },
                          }}
                          exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                        >
                          {group.contracts.map((contract) => (
                            <div
                              key={`${group.key}-${contract.contractCode}`}
                              className="border-t border-[#EDF2F7]"
                            >
                              <div className="flex items-center justify-between gap-2 bg-[#FAFBFD] px-3.5 py-2 text-[11px]">
                                <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                                  <CodeChip
                                    value={contract.contractCode}
                                    copyable
                                    className="inline-flex shrink-0"
                                  />
                                  {contract.contractName && (
                                    <span className="truncate font-medium text-slate-700">
                                      {contract.contractName}
                                    </span>
                                  )}
                                </div>
                                <span className="shrink-0 tabular-nums text-slate-400">
                                  {contract.items.length}项 · {contract.totalQty}台
                                </span>
                              </div>

                              <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                                {contract.items.map((row) => {
                                  const hasDistinctGateway = Boolean(
                                    row.gatewayId && row.gatewayId !== row.snCode
                                  );
                                  const track = computeWarrantyTrack(
                                    row.serviceStart,
                                    row.serviceEnd,
                                    row.status as AssetWarrantyStatus,
                                    todayMs
                                  );
                                  const style = TRACK_STYLE[track.tone];
                                  const isHighlighted = highlightedAssetId === row.id;
                                  const needsRenew =
                                    track.status === '即将过保' || track.status === '已过保';

                                  return (
                                    <div
                                      key={row.id}
                                      ref={(el) => {
                                        rowRefs.current[row.id] = el;
                                      }}
                                      className={`px-3.5 py-3 text-xs transition-colors ${
                                        isHighlighted
                                          ? 'bg-[#EEF3FF] shadow-[inset_3px_0_0_#2356D8]'
                                          : 'bg-white'
                                      }`}
                                    >
                                      {/* 设备主标题与状态 */}
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-1.5">
                                            <VendorLogo brand={row.brand} size="xs" />
                                            <span className="truncate text-[13px] font-semibold text-slate-900">
                                              {row.productName}
                                            </span>
                                          </div>
                                          {row.spec && row.spec.trim() !== row.productName.trim() && (
                                            <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                                              {row.spec}
                                            </div>
                                          )}
                                          {row.remark && (
                                            <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-500">
                                              {row.remark}
                                            </div>
                                          )}
                                        </div>
                                        <div className="shrink-0">
                                          <StatusBadge value={track.status} />
                                        </div>
                                      </div>

                                      {/* SN 可复制胶囊 + 维保周期倒计时（单层扁平布局，杜绝盒套盒） */}
                                      <div className="mt-2 space-y-2 border-t border-[#F1F5F9] pt-2">
                                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                            <CodeChip
                                              value={row.snCode}
                                              copyable
                                              className="inline-flex max-w-full"
                                            />
                                            {row.qty > 1 && (
                                              <span className="shrink-0 rounded bg-[#F1F5F9] px-1 py-0.5 text-[10px] font-semibold tabular-nums text-slate-500">
                                                +{row.qty - 1}
                                              </span>
                                            )}
                                            {hasDistinctGateway && row.gatewayId && (
                                              <span className="truncate font-mono text-[10.5px] text-slate-500">
                                                网关 {row.gatewayId}
                                              </span>
                                            )}
                                          </div>
                                          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-700">
                                            × {row.qty} 台
                                          </span>
                                        </div>

                                        <div>
                                          <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                                            <span className="truncate text-slate-500">
                                              {row.serviceStart ? `${row.serviceStart} ~ ` : '止 '}
                                              <strong className="font-semibold text-slate-700">
                                                {row.serviceEnd}
                                              </strong>
                                            </span>
                                            <span
                                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold leading-none tabular-nums ring-1 ring-inset ${style.pill}`}
                                            >
                                              {track.remainLabel}
                                            </span>
                                          </div>
                                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E8EEF5]">
                                            <div
                                              className={`h-full rounded-full transition-all duration-300 ${style.bar}`}
                                              style={{ width: `${track.pct}%` }}
                                            />
                                          </div>
                                        </div>
                                      </div>

                                      {/* 续费跟进快捷入口（不重复渲染品牌 Logo） */}
                                      {onRenewAsset && (
                                        <div className="mt-2.5 flex items-center justify-between gap-2">
                                          <span className="text-[11px] text-slate-400">
                                            {row.brand}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() => onRenewAsset(row)}
                                            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-[11.5px] font-semibold transition ${
                                              needsRenew
                                                ? 'border border-[#C7D8FE] bg-[#EEF3FF] text-[#1D46B8] active:bg-[#DCE7FF]'
                                                : 'border border-[#E2E8F0] bg-white text-slate-600 active:bg-[#F3F6FA]'
                                            }`}
                                          >
                                            <RefreshCw className="h-3 w-3" />
                                            <span>{needsRenew ? '立即续费跟进' : '续费计划'}</span>
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          /* 平板与桌面端（>=768px）：平板（含 1024px 侧栏展开）自动合并品牌至首列避免横向溢挤，xl+ 保持完整 6 列 */
          <div className="overflow-x-auto">
            <div className="xl:min-w-[860px]">
              {groups.length > 0 && !allCollapsed && (
                <div className="grid grid-cols-[minmax(180px,1.4fr)_minmax(145px,1.05fr)_52px_minmax(175px,1.25fr)_84px] border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-[11px] font-semibold text-slate-500 xl:grid-cols-[minmax(195px,1.35fr)_110px_minmax(175px,1.1fr)_64px_minmax(215px,1.3fr)_88px]">
                  <div className="pl-5">产品型号与规格</div>
                  <div className="hidden xl:block">原厂品牌</div>
                  <div>SN 码 / 网关 ID</div>
                  <div className="pr-3 text-right xl:pr-4">数量</div>
                  <div className="pl-2 xl:pl-4">维保周期与剩余天数</div>
                  <div className="text-right">状态</div>
                </div>
              )}

              {groups.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-14 text-center text-xs text-slate-400">
                  <span>未匹配到客户资产记录</span>
                  {onClearFilters && (
                    <button
                      type="button"
                      onClick={onClearFilters}
                      className="oa-btn-subtle h-7 px-3 text-[11px]"
                    >
                      重置筛选条件
                    </button>
                  )}
                </div>
              ) : (
                groups.map((group) => {
                  const isCollapsed = Boolean(collapsed[group.key]);
                  return (
                    <div key={group.key} className="border-b border-[#E2E8F0] last:border-b-0">
                      {/* 一级折叠行：客户公司 */}
                      <div
                        role="button"
                        aria-expanded={!isCollapsed}
                        tabIndex={0}
                        onClick={() =>
                          setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                        }
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget || e.repeat || e.nativeEvent.isComposing) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }));
                          }
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#F3F6FA]/85 px-4 py-2.5 text-left transition-colors hover:bg-[#EAF0F8] lg:px-5"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <ChevronRight
                            className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200 ${
                              isCollapsed ? '' : 'rotate-90 text-[#2356D8]'
                            }`}
                          />
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white text-[#2356D8] ring-1 ring-inset ring-[#DCE3EE]">
                            <Building2 className="h-3.5 w-3.5" />
                          </span>
                          <span className="truncate text-[13px] font-bold text-slate-900">
                            {group.customerName}
                          </span>
                          <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-600 ring-1 ring-inset ring-[#DCE3EE]">
                            {group.contracts.length} 份合同 · {group.itemCount} 项 · {group.totalQty} 台
                          </span>
                          <span className="hidden h-3.5 w-px bg-[#D4DCE8] xl:inline-block" aria-hidden="true" />
                          <div
                            className="flex flex-wrap items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {group.brands.map((b) => {
                              const selected = activeBrand === b;
                              return (
                                <button
                                  key={b}
                                  type="button"
                                  aria-pressed={selected}
                                  disabled={!onSelectBrand}
                                  onClick={() => onSelectBrand?.(selected ? '全部' : b)}
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium transition ${
                                    selected
                                      ? 'bg-[#2356D8] text-white shadow-sm'
                                      : 'bg-white text-slate-700 ring-1 ring-inset ring-[#DCE3EE] hover:border-[#2356D8] hover:text-[#1D46B8]'
                                  }`}
                                >
                                  <VendorLogo brand={b} size="xs" />
                                  <span>{b}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2.5 text-[11px]">
                          <span className="hidden tabular-nums text-slate-500 xl:inline">
                            最早到期 <strong className="font-semibold text-slate-700">{group.earliestEnd}</strong>
                          </span>
                          <StatusBadge value={group.worstStatus} />
                        </div>
                      </div>

                      {/* 展开内容：该客户名下全部合同与原厂设备维保清单 */}
                      <AnimatePresence initial={false}>
                        {!isCollapsed && (
                          <motion.div
                            initial={{ height: 0, opacity: 0, overflow: 'hidden' }}
                            animate={{
                              height: 'auto',
                              opacity: 1,
                              transitionEnd: { overflow: 'visible' },
                            }}
                            exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          >
                            {group.contracts.map((contract) => (
                              <div
                                key={`${group.key}-${contract.contractCode}`}
                                className="border-b border-[#EDF2F7] last:border-b-0"
                              >
                                {/* 合同维度子行 */}
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F1F5F9] bg-[#FAFBFD] px-5 py-1.5 pl-9 text-[11px] lg:pl-11">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <FileText className="h-3 w-3 shrink-0 text-[#2356D8]" />
                                    <CodeChip
                                      value={contract.contractCode}
                                      copyable
                                      className="inline-flex w-fit"
                                    />
                                    {contract.contractName && (
                                      <span className="truncate font-medium text-slate-700">
                                        {contract.contractName}
                                      </span>
                                    )}
                                  </div>
                                  <span className="shrink-0 tabular-nums text-slate-400">
                                    {contract.items.length} 项 · {contract.totalQty} 台
                                  </span>
                                </div>

                                {/* 原厂设备维保清单明细行 */}
                                {contract.items.map((row) => {
                                  const hasDistinctGateway = Boolean(
                                    row.gatewayId && row.gatewayId !== row.snCode
                                  );
                                  const track = computeWarrantyTrack(
                                    row.serviceStart,
                                    row.serviceEnd,
                                    row.status as AssetWarrantyStatus,
                                    todayMs
                                  );
                                  const style = TRACK_STYLE[track.tone];
                                  const isHighlighted = highlightedAssetId === row.id;
                                  const needsRenew =
                                    track.status === '即将过保' || track.status === '已过保';

                                  return (
                                    <div
                                      key={row.id}
                                      ref={(el) => {
                                        rowRefs.current[row.id] = el;
                                      }}
                                      className={`grid grid-cols-[minmax(180px,1.4fr)_minmax(145px,1.05fr)_52px_minmax(175px,1.25fr)_84px] items-center border-b border-[#F1F5F9] px-4 py-2.5 text-xs transition-colors last:border-b-0 xl:grid-cols-[minmax(195px,1.35fr)_110px_minmax(175px,1.1fr)_64px_minmax(215px,1.3fr)_88px] ${
                                        isHighlighted
                                          ? 'bg-[#EEF3FF] shadow-[inset_3px_0_0_#2356D8]'
                                          : 'bg-white hover:bg-[#F5F8FF] hover:shadow-[inset_3px_0_0_#2356D8]'
                                      }`}
                                    >
                                      <div className="min-w-0 pl-4 pr-2 xl:pl-5 xl:pr-3">
                                        <div className="flex items-center gap-1.5">
                                          <span className="shrink-0 xl:hidden">
                                            <VendorLogo brand={row.brand} size="xs" />
                                          </span>
                                          <span className="truncate font-semibold text-slate-900">
                                            {row.productName}
                                          </span>
                                        </div>
                                        {row.spec && row.spec.trim() !== row.productName.trim() && (
                                          <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                                            {row.spec}
                                          </div>
                                        )}
                                        {row.remark && (
                                          <div className="mt-0.5 truncate text-[11px] text-slate-500" title={row.remark}>
                                            {row.remark}
                                          </div>
                                        )}
                                      </div>

                                      <div className="hidden min-w-0 pr-2 xl:block">
                                        <VendorLogo brand={row.brand} size="xs" showName />
                                      </div>

                                      <div className="flex min-w-0 flex-col items-start pr-2">
                                        <div className="flex max-w-full items-center gap-1.5">
                                          <CodeChip
                                            value={row.snCode}
                                            copyable
                                            className="inline-flex max-w-full w-fit"
                                          />
                                          {row.qty > 1 && (
                                            <span className="shrink-0 rounded bg-[#F1F5F9] px-1 py-0.5 text-[10px] font-semibold tabular-nums text-slate-500">
                                              +{row.qty - 1}
                                            </span>
                                          )}
                                        </div>
                                        {hasDistinctGateway && row.gatewayId && (
                                          <div className="mt-1 flex max-w-full items-center gap-1 font-mono text-[10.5px] text-slate-400">
                                            <span className="shrink-0">网关</span>
                                            <span className="truncate text-slate-600">{row.gatewayId}</span>
                                          </div>
                                        )}
                                      </div>

                                      <div className="pr-3 text-right font-semibold tabular-nums text-slate-900 xl:pr-4">
                                        {row.qty}
                                      </div>

                                      {/* 维保起止日期 + 精确剩余天数 + 进度轨 */}
                                      <div className="pl-2 pr-2 xl:pl-4">
                                        <div className="flex items-center justify-between gap-1.5 text-[10.5px] tabular-nums">
                                          <span className="truncate text-slate-500">
                                            <span className="hidden xl:inline">
                                              {row.serviceStart ? `${row.serviceStart} ~ ` : ''}
                                            </span>
                                            <strong className="font-semibold text-slate-700">
                                              {row.serviceEnd}
                                            </strong>
                                          </span>
                                          <span
                                            className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none tabular-nums ring-1 ring-inset ${style.pill}`}
                                          >
                                            {track.remainLabel}
                                          </span>
                                        </div>
                                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                                          <div
                                            className={`h-full rounded-full transition-all duration-300 ${style.bar}`}
                                            style={{ width: `${track.pct}%` }}
                                          />
                                        </div>
                                      </div>

                                      <div className="flex flex-col items-end gap-1 text-right">
                                        <StatusBadge value={track.status} />
                                        {onRenewAsset && needsRenew && (
                                          <button
                                            type="button"
                                            onClick={() => onRenewAsset(row)}
                                            className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#2356D8] hover:underline"
                                          >
                                            <RefreshCw className="h-2.5 w-2.5" />
                                            续费
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            ))}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
        <TableFooter total={totalUnfilteredCount ?? allAssets.length} filteredTotal={totalCount} />
      </section>
    </div>
  );
};
