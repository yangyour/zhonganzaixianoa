import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileText,
  HardDrive,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { CategoryBar } from '@/components/ui/DataVizKit';
import { CodeChip, TableFooter } from '@/components/ui/TableKit';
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
  worstStatus: string;
}

interface AssetWarrantyLedgerProps {
  groups: AssetCompanyGroup[];
  totalCount: number;
  allAssets: AssetLedgerItem[];
  activeBrand?: string;
  onSelectBrand?: (brand: string) => void;
}

function parseDateMs(dateStr?: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]).getTime();
}

function computeWarrantyTrack(serviceStart: string | undefined, serviceEnd: string, status: string, todayMs: number) {
  const endMs = parseDateMs(serviceEnd);
  const startMs = parseDateMs(serviceStart) ?? (endMs ? endMs - 365 * 3 * 86400000 : null);

  if (!endMs || !startMs) {
    return { pct: 50, remainLabel: serviceEnd, tone: 'emerald' as const };
  }

  const remainDays = Math.ceil((endMs - todayMs) / 86400000);
  const totalSpan = Math.max(86400000, endMs - startMs);
  const elapsed = Math.max(0, Math.min(totalSpan, todayMs - startMs));
  const pct = Math.max(4, Math.min(100, Math.round((elapsed / totalSpan) * 100)));

  if (status === '已过保' || remainDays <= 0) {
    return {
      pct: 100,
      remainLabel: remainDays < 0 ? `已过保 ${Math.abs(remainDays)}天` : '已到期',
      tone: 'rose' as const,
    };
  }
  if (status === '即将过保' || remainDays <= 90) {
    return {
      pct,
      remainLabel: `剩 ${remainDays}天`,
      tone: 'amber' as const,
    };
  }
  return {
    pct,
    remainLabel: remainDays >= 365 ? `剩 ${(remainDays / 365).toFixed(1)}年` : `剩 ${remainDays}天`,
    tone: 'emerald' as const,
  };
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

export const AssetWarrantyLedger: React.FC<AssetWarrantyLedgerProps> = ({
  groups,
  totalCount,
  allAssets,
  activeBrand = '全部',
  onSelectBrand,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const todayMs = useMemo(() => parseDateMs(getTodayStr()) ?? Date.now(), []);

  const healthSegments = useMemo(() => {
    const active = allAssets.filter((a) => a.status === '在使用').length;
    const soon = allAssets.filter((a) => a.status === '即将过保').length;
    const expired = allAssets.filter((a) => a.status === '已过保').length;
    return [
      { label: '在保运行', value: active, color: '#0F8A5F' },
      { label: '即将过保', value: soon, color: '#D97706' },
      { label: '已过保', value: expired, color: '#DC2626' },
    ];
  }, [allAssets]);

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

  return (
    <div className="mx-4 mb-6 space-y-3.5 lg:mx-6">
      {/* 顶部维保健康分布条 */}
      {allAssets.length > 0 && (
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-5 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="mb-2 flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800">维保周期健康分布</span>
            <span className="tabular-nums text-slate-400">共 {allAssets.length} 项在档设备</span>
          </div>
          <CategoryBar segments={healthSegments} height={8} unit=" 项" />
        </div>
      )}

      {/* 按「公司 → 合同清单」归并展示，品牌后置并支持点选筛选 */}
      <section className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        {/* 卡片顶栏 */}
        <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#FAFBFD] px-5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#EEF3FF] text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70">
              <HardDrive className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-[13px] font-semibold text-slate-900">客户合同设备清单</h2>
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]/70">
              {groups.length} 家客户
            </span>
            {activeBrand !== '全部' && onSelectBrand && (
              <button
                type="button"
                onClick={() => onSelectBrand('全部')}
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200 transition hover:bg-amber-100"
              >
                <span>品牌：{activeBrand}</span>
                <span className="text-amber-600">×</span>
              </button>
            )}
          </div>

          {groups.length > 1 && (
            <button
              type="button"
              onClick={toggleAll}
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2 text-[11px] font-medium text-slate-600 transition hover:border-[#BAC6D8] hover:bg-[#F8FAFC] hover:text-slate-900"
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

        {/* 列头（产品与规格在前，品牌后置，SN/数量/维保/状态依次排列） */}
        <div className="overflow-x-auto">
          <div className="min-w-[820px]">
            <div className="grid grid-cols-[minmax(190px,1.35fr)_96px_minmax(155px,1.05fr)_52px_minmax(195px,1.25fr)_80px] border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 text-[11px] font-semibold text-slate-500">
              <div>产品与规格型号</div>
              <div>品牌</div>
              <div>SN 码 / 网关</div>
              <div className="text-right">数量</div>
              <div className="pl-4">维保生命周期</div>
              <div className="text-right">状态</div>
            </div>

            {groups.length === 0 ? (
              <div className="py-14 text-center text-xs text-slate-400">未匹配到设备资产记录</div>
            ) : (
              groups.map((group) => {
                const isCollapsed = Boolean(collapsed[group.key]);
                return (
                  <div key={group.key} className="border-b border-[#E2E8F0] last:border-b-0">
                    {/* 公司一级分组头：公司名居前，合同数/设备数紧随，所购多品牌放于公司之后 */}
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setCollapsed((prev) => ({ ...prev, [group.key]: !prev[group.key] }));
                        }
                      }}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 border-b border-[#EDF2F7] bg-[#F3F6FA]/85 px-5 py-2.5 text-left transition-colors hover:bg-[#EDF2F8]"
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
                        <span className="hidden h-3.5 w-px bg-[#D4DCE8] sm:inline-block" aria-hidden="true" />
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
                                onClick={() => onSelectBrand?.(selected ? '全部' : b)}
                                title={selected ? '点击显示全部品牌' : `仅查看 ${b} 品牌`}
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium transition ${
                                  selected
                                    ? 'bg-[#2356D8] text-white shadow-sm'
                                    : 'bg-white text-slate-600 ring-1 ring-inset ring-[#DCE3EE] hover:border-[#2356D8] hover:text-[#1D46B8]'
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
                        <span className="hidden tabular-nums text-slate-400 sm:inline">
                          最早到期 {group.earliestEnd}
                        </span>
                        <StatusBadge value={group.worstStatus} />
                      </div>
                    </div>

                    {/* 展开内容：按该公司名下「合同清单」逐份呈现全部品牌设备 */}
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
                            <div key={`${group.key}-${contract.contractCode}`} className="border-b border-[#EDF2F7] last:border-b-0">
                              {/* 合同维度子标题行 */}
                              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAFBFD] px-5 py-1.5 pl-11 text-[11px] border-b border-[#F1F5F9]">
                                <div className="flex min-w-0 items-center gap-2">
                                  <FileText className="h-3 w-3 shrink-0 text-[#2356D8]" />
                                  <CodeChip value={contract.contractCode} copyable />
                                  {contract.contractName && (
                                    <span className="truncate font-medium text-slate-700">
                                      {contract.contractName}
                                    </span>
                                  )}
                                </div>
                                <span className="shrink-0 tabular-nums text-slate-400">
                                  清单 {contract.items.length} 项 · {contract.totalQty} 台
                                </span>
                              </div>

                              {/* 合同下的设备明细行 */}
                              {contract.items.map((row) => {
                                const hasDistinctGateway = Boolean(
                                  row.gatewayId && row.gatewayId !== row.snCode
                                );
                                const track = computeWarrantyTrack(
                                  row.serviceStart,
                                  row.serviceEnd,
                                  row.status,
                                  todayMs
                                );
                                const style = TRACK_STYLE[track.tone];

                                return (
                                  <div
                                    key={row.id}
                                    className="grid grid-cols-[minmax(190px,1.35fr)_96px_minmax(155px,1.05fr)_52px_minmax(195px,1.25fr)_80px] items-center border-b border-[#F1F5F9] bg-white px-4 py-2.5 text-xs transition-colors last:border-b-0 hover:bg-[#F5F8FF] hover:shadow-[inset_3px_0_0_#2356D8]"
                                  >
                                    <div className="min-w-0 pr-3 pl-5">
                                      <div className="truncate font-semibold text-slate-900">
                                        {row.productName}
                                      </div>
                                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                                        {row.spec}
                                      </div>
                                    </div>

                                    <div className="min-w-0 pr-2">
                                      <VendorLogo brand={row.brand} size="xs" showName />
                                    </div>

                                    <div className="min-w-0 pr-2">
                                      <CodeChip value={row.snCode} />
                                      {hasDistinctGateway && (
                                        <div className="mt-1 truncate font-mono text-[10.5px] text-slate-400">
                                          网关 {row.gatewayId}
                                        </div>
                                      )}
                                    </div>

                                    <div className="text-right font-semibold tabular-nums text-slate-900">
                                      {row.qty}
                                    </div>

                                    {/* 可视化维保生命周期进度轨 */}
                                    <div className="pl-4 pr-2">
                                      <div className="flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
                                        <span className="text-slate-500">
                                          {row.serviceStart ? `${row.serviceStart} ~ ` : '止 '}
                                          <strong className="font-semibold text-slate-700">
                                            {row.serviceEnd}
                                          </strong>
                                        </span>
                                        <span
                                          className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ring-1 ring-inset ${style.pill}`}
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

                                    <div className="text-right">
                                      <StatusBadge value={row.status} />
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
        <TableFooter total={totalCount} />
      </section>
    </div>
  );
};
