import React, { useEffect, useMemo, useState } from 'react';
import { Select } from 'antd';
import { Activity, AlertTriangle, Award, PieChart, RefreshCw, ShieldAlert } from 'lucide-react';
import { DonutBreakdown } from '@/components/common/EChart';
import {
  AvatarChip,
  EmptyState,
  FilterToolbar,
  MetricBand,
  MetricTile,
  SegmentedTabs,
  SurfaceCard,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import {
  getCommerceAnalyticsBoard,
  type CommerceAnalyticsBoardData,
  type CommerceAnalyticsGranularity,
  type ContractRejectMajorCategory,
} from '@/services/api/commerce.api';
import { useOAStore } from '@/store/OAStoreContext';

const SALES_STAGE_COLORS: Record<string, string> = {
  待审批: '#D97706',
  待采购: '#2356D8',
  待入库: '#0E7490',
  待出库: '#4338CA',
  待交付: '#0F8A5F',
  待核销: '#4338CA',
  已完成: '#059669',
};

const PURCHASE_STAGE_COLORS: Record<string, string> = {
  待审批: '#D97706',
  待到货: '#2356D8',
  部分入库: '#0E7490',
  待付款: '#4338CA',
  已完成: '#0F8A5F',
};

const REJECT_CATEGORY_COLORS: Record<ContractRejectMajorCategory, string> = {
  厂家原因: '#2356D8',
  商务原因: '#D97706',
  渠道原因: '#DC2626',
};

interface CommerceAnalyticsBoardPanelProps {
  refreshSeq?: number;
  embedded?: boolean;
  hideKpiBand?: boolean;
  onSelectAbnormal?: () => void;
}

export const CommerceAnalyticsBoardPanel: React.FC<CommerceAnalyticsBoardPanelProps> = ({
  refreshSeq = 0,
  embedded = false,
  hideKpiBand = false,
  onSelectAbnormal,
}) => {
  const { getVisibleHubRows, isFeatureEnabled } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const loanEnabled = isFeatureEnabled('commerce.loan');
  const salesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);
  const purchaseContracts = useMemo(() => getVisibleHubRows('purchaseContracts'), [getVisibleHubRows]);
  const loanContracts = useMemo(
    () => (loanEnabled ? getVisibleHubRows('loanContracts') : []),
    [getVisibleHubRows, loanEnabled]
  );

  const [granularity, setGranularity] = useState<CommerceAnalyticsGranularity>('YEAR');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [handlerId, setHandlerId] = useState<string>('全部');
  const [channelId, setChannelId] = useState<string>('全部');
  const [customerId, setCustomerId] = useState<string>('全部');
  const [board, setBoard] = useState<CommerceAnalyticsBoardData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [retryTick, setRetryTick] = useState<number>(0);

  const invalidCustomRange = Boolean(
    granularity === 'CUSTOM' && startDate && endDate && startDate > endDate
  );

  useEffect(() => {
    if (invalidCustomRange) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    void getCommerceAnalyticsBoard(
      {
        granularity,
        startDate: granularity === 'CUSTOM' ? startDate || undefined : undefined,
        endDate: granularity === 'CUSTOM' ? endDate || undefined : undefined,
        handlerId,
        channelId,
        customerId,
      },
      { salesContracts, purchaseContracts, loanContracts },
      controller.signal
    )
      .then((res) => {
        if (!controller.signal.aborted) setBoard(res.data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : '加载商务看板数据失败');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [granularity, startDate, endDate, invalidCustomRange, handlerId, channelId, customerId, refreshSeq, retryTick, salesContracts, purchaseContracts, loanContracts]);

  const salesDonut = useMemo(
    () =>
      (board?.salesStageBreakdown || []).map((item) => ({
        name: item.stage,
        value: item.count,
        color: SALES_STAGE_COLORS[item.stage] || '#2356D8',
      })),
    [board]
  );

  const purchaseDonut = useMemo(
    () =>
      (board?.purchaseStageBreakdown || []).map((item) => ({
        name: item.stage,
        value: item.count,
        color: PURCHASE_STAGE_COLORS[item.stage] || '#0F8A5F',
      })),
    [board]
  );

  const rejectCategoryDonut = useMemo(
    () =>
      (board?.rejectionByCategory || []).map((item) => ({
        name: item.category,
        value: item.count,
        color: REJECT_CATEGORY_COLORS[item.category] || '#2356D8',
      })),
    [board]
  );

  const totalRejections = useMemo(
    () => (board?.rejectionByCategory || []).reduce((s, x) => s + x.count, 0),
    [board]
  );
  const maxWorkload = useMemo(
    () => Math.max(1, ...(board?.workloadRanking || []).map((r) => r.totalCount)),
    [board]
  );
  const kpis = board?.kpis;
  const hasFilter =
    handlerId !== '全部' ||
    channelId !== '全部' ||
    customerId !== '全部' ||
    (granularity === 'CUSTOM' && Boolean(startDate || endDate));

  return (
    <div className={embedded ? 'space-y-3.5' : 'space-y-3.5 pb-6'}>
      <FilterToolbar
        className={
          embedded
            ? 'rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5'
            : 'px-3.5 py-2.5 sm:px-4 lg:px-6'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              layoutId={embedded ? 'com-board-gran-emb' : 'com-board-gran'}
              value={granularity}
              onChange={(v) => setGranularity(v as CommerceAnalyticsGranularity)}
              options={[
                { value: 'WEEK', label: '本周' },
                { value: 'MONTH', label: '本月' },
                { value: 'YEAR', label: '本年' },
                { value: 'CUSTOM', label: '自定义' },
              ]}
            />
            {granularity === 'CUSTOM' && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <input
                  type="date"
                  aria-invalid={invalidCustomRange}
                  aria-label="开始日期"
                  max={endDate || undefined}
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={`oa-input h-7 w-[124px] py-0 text-[11.5px] tabular-nums ${invalidCustomRange ? '!border-[#DC2626]' : ''}`}
                />
                <span className="text-slate-400">~</span>
                <input
                  type="date"
                  aria-invalid={invalidCustomRange}
                  aria-label="结束日期"
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className={`oa-input h-7 w-[124px] py-0 text-[11.5px] tabular-nums ${invalidCustomRange ? '!border-[#DC2626]' : ''}`}
                />
                {invalidCustomRange && (
                  <span role="alert" className="text-[11px] font-medium text-[#DC2626]">开始日期不能晚于结束日期</span>
                )}
              </div>
            )}
            {loading && <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-400" />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              size="small"
              aria-label="商务经办人"
              value={handlerId}
              onChange={setHandlerId}
              className="oa-antd-select-xs w-[120px]"
              options={[
                { value: '全部', label: '全部商务' },
                ...(board?.handlers || []).map((h) => ({ value: h.id, label: h.name })),
              ]}
            />
            {channelEnabled && (
              <Select
                size="small"
                aria-label="下游渠道"
                showSearch
                optionFilterProp="label"
                value={channelId}
                onChange={setChannelId}
                className="oa-antd-select-xs w-[152px]"
                options={[
                  { value: '全部', label: '全部渠道' },
                  ...(board?.channels || []).map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            )}
            <Select
              size="small"
              aria-label={channelEnabled ? '终端客户' : '客户名称'}
              showSearch
              optionFilterProp="label"
              value={customerId}
              onChange={setCustomerId}
              className="oa-antd-select-xs w-[160px]"
              options={[
                { value: '全部', label: '全部客户' },
                ...(board?.customers || []).map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
            {hasFilter && (
              <button
                type="button"
                onClick={() => {
                  setGranularity('YEAR');
                  setHandlerId('全部');
                  setChannelId('全部');
                  setCustomerId('全部');
                  setStartDate('');
                  setEndDate('');
                }}
                className="oa-btn-ghost h-7 whitespace-nowrap px-2.5 text-[11.5px]"
              >
                重置
              </button>
            )}
          </div>
        </div>
      </FilterToolbar>

      {loadError && (
        <div className={embedded ? '' : 'px-3.5 sm:px-4 lg:px-6'}>
          <div role="alert" className="flex flex-wrap items-center gap-2 justify-between rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2.5 text-xs text-[#BE123C]">
            <span className="min-w-0 break-words">{loadError}</span>
            <button type="button" onClick={() => setRetryTick((n) => n + 1)} className="oa-btn-subtle h-7 px-2.5 text-[11px]">
              重试
            </button>
          </div>
        </div>
      )}

      {!hideKpiBand && (
      <MetricBand
        cols={loanEnabled ? 5 : 4}
        className={
          embedded
            ? `!px-0 !pt-0 [&>div>div]:grid-cols-2 ${loanEnabled ? 'lg:[&>div>div]:grid-cols-5' : 'lg:[&>div>div]:grid-cols-4'}`
            : `[&>div>div]:grid-cols-2 ${loanEnabled ? 'lg:[&>div>div]:grid-cols-5' : 'lg:[&>div>div]:grid-cols-4'}`
        }
      >
        <MetricTile
          label="销售合同"
          value={`${kpis?.salesContractCount ?? 0} 单`}
          subLabel={`¥${((kpis?.salesContractAmount || 0) / 10000).toFixed(1)}万`}
          tone="brand"
        />
        <MetricTile
          label="采购合同"
          value={`${kpis?.purchaseContractCount ?? 0} 单`}
          subLabel={`¥${((kpis?.purchaseContractAmount || 0) / 10000).toFixed(1)}万`}
          tone="emerald"
        />
        {loanEnabled && (
          <MetricTile
            label="借测单"
            value={`${kpis?.loanOrderCount ?? 0} 单`}
            tone="slate"
          />
        )}
        <MetricTile
          label="异常合同"
          value={`${kpis?.abnormalContractCount ?? 0} 单`}
          subLabel={onSelectAbnormal ? '查看异常清单' : '特价 / 账期 / 驳回'}
          tone="rose"
          onClick={onSelectAbnormal}
        />
        <MetricTile
          label="应收账款"
          value={`¥${((kpis?.receivableAmount || 0) / 10000).toFixed(1)}万`}
          subLabel="未核销尾款"
          tone="amber"
        />
      </MetricBand>
      )}

      <div className={embedded ? 'space-y-3.5' : 'space-y-3.5 px-3.5 sm:px-4 lg:px-6'}>
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <SurfaceCard title="商务部工作量排名" icon={<Award className="h-3.5 w-3.5" />} tone="brand" noPadding className="xl:col-span-6">
            <div role="region" tabIndex={0} aria-label="商务工作量" className="overflow-x-auto">
              <table className="oa-table w-full min-w-[520px] text-xs">
                <thead>
                  <tr>
                    <th className="py-2.5 pl-4 pr-2">商务经办人</th>
                    <th className="px-2 py-2.5 text-right">正常合同</th>
                    <th className="px-2 py-2.5 text-right">异常合同</th>
                    <th className="px-2 py-2.5 text-right">采购单</th>
                    {loanEnabled && <th className="px-2 py-2.5 text-right">借测单</th>}
                    <th className="py-2.5 pl-2 pr-4 text-right">总计</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && !board ? (
                    <TableSkeletonRows cols={loanEnabled ? 6 : 5} rows={4} />
                  ) : (board?.workloadRanking || []).length === 0 ? (
                    <tr><td colSpan={loanEnabled ? 6 : 5} className="py-6"><EmptyState title="当前筛选条件下暂无商务工作量数据" /></td></tr>
                  ) : (
                    (board?.workloadRanking || []).map((row, idx) => (
                      <tr key={row.userId} className="oa-row">
                        <td className="py-2.5 pl-4 pr-2">
                          <div className="flex items-center gap-2">
                            <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold tabular-nums ${idx === 0 ? 'bg-[#EEF3FF] text-[#2356D8]' : 'bg-[#F1F5F9] text-slate-500'}`}>
                              {idx + 1}
                            </span>
                            <AvatarChip name={row.userName} showName size="sm" />
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-right font-medium tabular-nums text-slate-800">{row.normalSalesCount}</td>
                        <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-[#DC2626]">{row.abnormalSalesCount}</td>
                        <td className="px-2 py-2.5 text-right tabular-nums text-slate-700">{row.purchaseCount}</td>
                        {loanEnabled && <td className="px-2 py-2.5 text-right tabular-nums text-slate-700">{row.loanCount}</td>}
                        <td className="py-2.5 pl-2 pr-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            <div className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-[#EEF2F7] sm:block">
                              <div className="h-full rounded-full bg-[#2356D8]" style={{ width: `${Math.round((row.totalCount / maxWorkload) * 100)}%` }} />
                            </div>
                            <span className="font-bold tabular-nums text-[#1D46B8]">{row.totalCount}</span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SurfaceCard>

          <SurfaceCard title="销售与采购履约阶段" icon={<Activity className="h-3.5 w-3.5" />} tone="emerald" noPadding className="xl:col-span-6">
            <div className="grid grid-cols-1 gap-4 px-4 py-4 sm:grid-cols-2 sm:divide-x sm:divide-[#EDF2F7]">
              <div className="sm:pr-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">销售履约阶段</span>
                  <span className="tabular-nums text-[11px] text-slate-400">{kpis?.salesContractCount ?? 0} 单</span>
                </div>
                {(kpis?.salesContractCount ?? 0) > 0 ? (
                  <DonutBreakdown data={salesDonut} centerValue={kpis?.salesContractCount ?? 0} centerLabel="销售合同" unit="单" layout="auto" ringSize={106} showDotGrid={false} />
                ) : (
                  <EmptyState title="当前周期暂无销售合同" />
                )}
              </div>
              <div className="border-t border-[#EDF2F7] pt-3.5 sm:border-t-0 sm:pl-4 sm:pt-0">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">采购履约阶段</span>
                  <span className="tabular-nums text-[11px] text-slate-400">{kpis?.purchaseContractCount ?? 0} 单</span>
                </div>
                {(kpis?.purchaseContractCount ?? 0) > 0 ? (
                  <DonutBreakdown data={purchaseDonut} centerValue={kpis?.purchaseContractCount ?? 0} centerLabel="采购合同" unit="单" layout="auto" ringSize={106} showDotGrid={false} />
                ) : (
                  <EmptyState title="当前周期暂无采购合同" />
                )}
              </div>
            </div>
          </SurfaceCard>
        </div>

        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
          <SurfaceCard title="审核驳回归属分布" icon={<PieChart className="h-3.5 w-3.5" />} tone="amber" noPadding className="xl:col-span-5">
            <div className="px-4 py-4">
              {totalRejections > 0 ? (
                <DonutBreakdown data={rejectCategoryDonut} centerValue={totalRejections} centerLabel="累计驳回" unit="次" layout="auto" ringSize={112} showDotGrid={false} />
              ) : (
                <EmptyState title="当前周期暂无驳回记录" />
              )}
              {(board?.recentRejections || []).length > 0 && (
                <div className="mt-4 divide-y divide-[#F1F5F9] border-t border-[#EDF2F7] pt-2">
                  {(board?.recentRejections || []).slice(0, 3).map((rec) => (
                    <div key={rec.id} className="flex items-start justify-between gap-2 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-slate-700">{rec.contractCode}</span>
                          <span className="whitespace-nowrap rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626]">{rec.majorCategory} · {rec.detailReason}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-500">{rec.comment}</div>
                      </div>
                      <span className="shrink-0 text-[10.5px] tabular-nums text-slate-400">{rec.reviewerName}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </SurfaceCard>

          <SurfaceCard
            title="驳回细项明细"
            icon={<ShieldAlert className="h-3.5 w-3.5" />}
            tone="rose"
            extra={
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums text-slate-500">
                <AlertTriangle className="h-3 w-3 text-[#D97706]" />
                共 {totalRejections} 次
              </span>
            }
            noPadding
            className="xl:col-span-7"
          >
            <div role="region" tabIndex={0} aria-label="驳回原因明细" className="overflow-x-auto">
              <table className="oa-table w-full min-w-[350px] text-xs">
                <thead>
                  <tr>
                    <th className="py-2 pl-4 pr-2">驳回细项</th>
                    <th className="px-2 py-2 text-right">次数</th>
                    <th className="py-2 pl-2 pr-4">占比</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && !board ? (
                    <TableSkeletonRows cols={3} rows={5} />
                  ) : (board?.rejectionByDetail || []).length === 0 ? (
                    <tr><td colSpan={3} className="py-6"><EmptyState title="当前周期暂无驳回记录" /></td></tr>
                  ) : (
                    (board?.rejectionByDetail || []).map((item) => (
                      <tr key={item.reason} className="oa-row">
                        <td className="py-2 pl-4 pr-2 font-medium text-slate-800">{item.reason}</td>
                        <td className="px-2 py-2 text-right font-semibold tabular-nums text-slate-900">{item.count}</td>
                        <td className="w-[48%] py-2 pl-2 pr-4">
                          <div className="flex items-center gap-2.5">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#F1F5F9]">
                              <div className="h-full rounded-full bg-[#2356D8] transition-all duration-300" style={{ width: `${Math.min(100, item.sharePct)}%` }} />
                            </div>
                            <span className="w-11 text-right text-[11px] font-semibold tabular-nums text-slate-600">{item.sharePct.toFixed(1)}%</span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </SurfaceCard>
        </div>
      </div>
    </div>
  );
};
