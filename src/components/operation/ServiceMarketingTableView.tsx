import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  GitMerge,
  MailCheck,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Target,
  TrendingUp,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { DataTableCard, EmptyState, ProgressBar, SegmentedTabs, SurfaceCard } from '@/components/ui/StripeKit';
import { getChannelCustomDicts } from '@/services/api/assetChannel.api';
import {
  addRenewalFollowLog,
  buildServiceMarketingSnapshot,
  claimRenewalPublicSea,
  listServiceMarketingRenewals,
  updateRenewalPoolOrStage,
  type RenewalExpiryWindow,
  type RenewalItemView,
  type RenewalPoolKey,
  type ServiceMarketingSnapshot,
} from '@/services/api/operation.api';
import { API_MODE } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type { CustomerAssetItem, HubRow } from '@/types/oa';

const WINDOW_TABS: { key: RenewalExpiryWindow; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: '30d', label: '30天过期' },
  { key: '60d', label: '60天过期' },
  { key: '90d', label: '90天内' },
  { key: '120d_plus', label: '90天+' },
  { key: 'expired', label: '已过期' },
  { key: 'won', label: '成功' },
  { key: 'lost', label: '失败' },
  { key: 'public_sea', label: '公海池' },
];

interface ServiceMarketingTableViewProps {
  renewRows: HubRow[];
  assets: CustomerAssetItem[];
  salesContracts: HubRow[];
  brandFilter: string;
  keyword: string;
  amountMasked?: boolean;
  selectedIds: string[];
  refreshVersion: number;
  onToggleSelect: (id: string) => void;
  onOpenDetail: (item: RenewalItemView, initialTab?: 'info' | 'service') => void;
  onOpenMerge: (items: RenewalItemView[]) => void;
  onDataChanged: () => void;
}

export const ServiceMarketingTableView: React.FC<ServiceMarketingTableViewProps> = ({
  renewRows,
  assets,
  salesContracts,
  brandFilter,
  keyword,
  amountMasked,
  selectedIds,
  refreshVersion,
  onToggleSelect,
  onOpenDetail,
  onOpenMerge,
  onDataChanged,
}) => {
  const { user, updateHubRow, isFeatureEnabled, pushToast } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const [subView, setSubView] = useState<'ledger' | 'coverage'>('ledger');
  const [expiryWindow, setExpiryWindow] = useState<RenewalExpiryWindow>('all');
  const [refreshState, setRefreshState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [retry, setRetry] = useState(0);
  const [advOpen, setAdvOpen] = useState(false);
  const [channelId, setChannelId] = useState('全部');
  const [channelLevel, setChannelLevel] = useState('全部');
  const [origContractNo, setOrigContractNo] = useState('');
  const [vendorOrderNo, setVendorOrderNo] = useState('');
  const [snCode, setSnCode] = useState('');
  const [isOrphan, setIsOrphan] = useState<'all' | 'yes' | 'no'>('all');
  const [renewedLastYear, setRenewedLastYear] = useState<'all' | 'yes' | 'no'>('all');
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [batchPool, setBatchPool] = useState<RenewalPoolKey>('可控');
  const [batchSaving, setBatchSaving] = useState(false);
  const [dictLevels, setDictLevels] = useState<string[]>([]);
  const [remoteSnapshot, setRemoteSnapshot] = useState<ServiceMarketingSnapshot | null>(null);

  useEffect(() => {
    if (!channelEnabled) return;
    void getChannelCustomDicts()
      .then((bundle) => {
        const activeLevels = bundle.coopLevels
          .filter((l) => l.status === '有效')
          .map((l) => l.name)
          .filter(Boolean);
        if (activeLevels.length > 0) setDictLevels(activeLevels);
      })
      .catch(() => {});
  }, [channelEnabled]);

  const advCount = [
    channelEnabled && channelId !== '全部',
    channelEnabled && channelLevel !== '全部',
    Boolean(origContractNo.trim()),
    Boolean(vendorOrderNo.trim()),
    Boolean(snCode.trim()),
    isOrphan !== 'all',
    renewedLastYear !== 'all',
  ].filter(Boolean).length;

  const localSnapshot = useMemo(
    () =>
      buildServiceMarketingSnapshot(
        { expiryWindow, brand: brandFilter, keyword, channelId, channelLevel, origContractNo, vendorOrderNo, snCode, isOrphan, renewedLastYear },
        { renewRows, assets, salesContracts }
      ),
    [expiryWindow, brandFilter, keyword, channelId, channelLevel, origContractNo, vendorOrderNo, snCode, isOrphan, renewedLastYear, renewRows, assets, salesContracts, refreshVersion]
  );

  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteSnapshot(null);
      return;
    }
    const ctrl = new AbortController();
    setRefreshState('loading');
    void listServiceMarketingRenewals(
      { expiryWindow, brand: brandFilter, keyword, channelId, channelLevel, origContractNo, vendorOrderNo, snCode, isOrphan, renewedLastYear },
      { renewRows, assets, salesContracts },
      ctrl.signal
    )
      .then((res) => {
        if (ctrl.signal.aborted) return;
        if (res.source === 'remote') {
          setRemoteSnapshot(res.data);
          setRefreshState('idle');
        } else {
          setRefreshState('failed');
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setRefreshState('failed');
      });
    return () => ctrl.abort();
  }, [retry, expiryWindow, brandFilter, keyword, channelId, channelLevel, origContractNo, vendorOrderNo, snCode, isOrphan, renewedLastYear, renewRows, assets, salesContracts, refreshVersion]);

  const snapshot = API_MODE === 'remote' && remoteSnapshot ? remoteSnapshot : localSnapshot;

  const channelLevelOptions = useMemo(() => {
    const set = new Set<string>(dictLevels);
    snapshot.channels.forEach((c) => c.level && set.add(c.level));
    if (set.size === 0) ['金牌总代', '核心银牌', '认证伙伴'].forEach((l) => set.add(l));
    return Array.from(set);
  }, [dictLevels, snapshot.channels]);

  const selectedItems = useMemo(() => snapshot.items.filter((i) => selectedIds.includes(i.id)), [snapshot.items, selectedIds]);

  const resetAdv = () => {
    setChannelId('全部');
    setChannelLevel('全部');
    setOrigContractNo('');
    setVendorOrderNo('');
    setSnCode('');
    setIsOrphan('all');
    setRenewedLastYear('all');
  };

  const handleClaim = async (item: RenewalItemView) => {
    if (claimingId) return;
    setClaimingId(item.id);
    try {
      const claimant = user?.name || '吴思琪';
      await claimRenewalPublicSea(item.id, claimant);
      onDataChanged();
      pushToast(`已认领「${item.customer}」续费商机至 ${claimant}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '认领失败，请重试', 'error');
    } finally {
      setClaimingId(null);
    }
  };

  const handleBatchSavePool = async () => {
    if (batchSaving || selectedItems.length === 0) return;
    const actionable = selectedItems.filter((it) => !it.isWon && it.autoStage !== '输单');
    if (actionable.length === 0) {
      pushToast('所选记录均已签约或输单，无需调整把握度', 'warning');
      return;
    }
    setBatchSaving(true);
    try {
      const op = user?.name || '吴思琪';
      let savedCount = 0;
      await Promise.all(
        actionable.map(async (it) => {
          if (API_MODE === 'remote') {
            const res = await updateRenewalPoolOrStage(it.id, { status: batchPool });
            if (res.source !== 'remote') return;
          } else {
            updateHubRow('renewProject', it.id, { status: batchPool });
          }
          await addRenewalFollowLog(it.id, `批量调整把握度为「${batchPool}」`, op, `${it.autoStage} ${it.stagePct}%`);
          savedCount += 1;
        })
      );
      if (savedCount === 0) {
        pushToast('批量保存未生效，请稍后重试', 'warning');
        return;
      }
      onDataChanged();
      pushToast(`已批量保存 ${savedCount} 条续费把握度为「${batchPool}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '批量保存失败', 'error');
    } finally {
      setBatchSaving(false);
    }
  };

  const { weightedHoldings, weightedForecast, coverageAnalysis } = snapshot;

  const emptyLedger = (
    <EmptyState title="当前筛选条件下暂无续费商机"
      action={(advCount > 0 || expiryWindow !== 'all') && (
        <button type="button" onClick={() => {
          resetAdv();
          setExpiryWindow('all');
        }} className="oa-btn-subtle min-h-9 text-xs">重置台账筛选</button>
      )}
    />
  );
  return (
    <div className="space-y-3.5 px-3.5 pb-6 pt-3.5 sm:px-4 lg:px-6">
      {refreshState === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-[#92400E]">
          续费台账未能更新
          <button type="button" onClick={() => setRetry((n) => n + 1)} className="oa-btn-subtle min-h-8">重试</button>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <SurfaceCard
          title="加权保有量"
          icon={<Target className="h-3.5 w-3.5" />}
          tone="brand"
          extra={<span className="text-xs font-bold tabular-nums text-[#2356D8]">{amountMasked ? '—' : `加权 ¥${weightedHoldings.totalWeightedWan.toFixed(1)}万`}</span>}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {weightedHoldings.rows.map((r) => (
              <div key={r.pool} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-800">{r.pool} ({r.weightPct}%)</span>
                  <span className="tabular-nums text-slate-400">{r.count}单</span>
                </div>
                <div className="text-sm font-bold tabular-nums text-slate-900">{amountMasked ? '—' : `¥${r.amountWan.toFixed(1)}万`}</div>
                <ProgressBar value={r.sharePct} tone={r.pool === '必签' ? 'emerald' : r.pool === '可控' ? 'brand' : r.pool === '参与' ? 'amber' : 'slate'} showLabel={false} widthClass="w-full" />
              </div>
            ))}
          </div>
        </SurfaceCard>

        <SurfaceCard
          title="加权业绩预测"
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
          extra={<span className="text-xs font-semibold tabular-nums text-[#0F8A5F]">完成率 {weightedForecast.completionPct}%</span>}
        >
          <div className="grid grid-cols-4 divide-x divide-[#EDF2F7] text-center">
            <div className="px-1">
              <div className="text-[11px] text-slate-500">季度续费目标</div>
              <div className="mt-1 text-sm font-bold tabular-nums text-slate-900">{amountMasked ? '—' : `¥${weightedForecast.quarterTargetWan}万`}</div>
            </div>
            <div className="px-1">
              <div className="text-[11px] text-slate-500">已签约</div>
              <div className="mt-1 text-sm font-bold tabular-nums text-[#0F8A5F]">{amountMasked ? '—' : `¥${weightedForecast.wonAmountWan.toFixed(1)}万`}</div>
            </div>
            <div className="px-1">
              <div className="text-[11px] text-slate-500">加权预估</div>
              <div className="mt-1 text-sm font-bold tabular-nums text-[#2356D8]">{amountMasked ? '—' : `¥${weightedForecast.estimatedTotalWan.toFixed(1)}万`}</div>
            </div>
            <div className="px-1">
              <div className="text-[11px] text-slate-500">目标缺口</div>
              <div className={`mt-1 text-sm font-bold tabular-nums ${weightedForecast.gapAmountWan > 0 ? 'text-[#D97706]' : 'text-[#0F8A5F]'}`}>
                {amountMasked ? '—' : weightedForecast.gapAmountWan > 0 ? `¥${weightedForecast.gapAmountWan.toFixed(1)}万` : '已达成'}
              </div>
            </div>
          </div>
        </SurfaceCard>
      </div>

      <SurfaceCard noPadding>
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedTabs
              layoutId="srv-mkt-subview"
              value={subView}
              onChange={(v) => setSubView(v as 'ledger' | 'coverage')}
              options={[
                { value: 'ledger', label: '续费台账' },
                { value: 'coverage', label: '覆盖推进分析' },
              ]}
            />
            {subView === 'ledger' && (
              <div className="flex flex-wrap items-center gap-1.5">
                {WINDOW_TABS.map((t) => {
                  const active = expiryWindow === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setExpiryWindow(t.key)}
                      className={`inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium transition ${
                        active ? 'bg-[#2356D8] font-semibold text-white shadow-sm' : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E7ECF4]'
                      }`}
                    >
                      <span>{t.label}</span>
                      <span className={`tabular-nums text-[10.5px] ${active ? 'text-white/85' : 'text-slate-400'}`}>{snapshot.windowCounts[t.key]}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {subView === 'ledger' && selectedItems.length >= 1 && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-[#DCE4F0] bg-[#FAFBFD] px-1.5 py-0.5 text-[11px]">
                <select
                  aria-label="批量调整把握度"
                  value={batchPool}
                  onChange={(e) => setBatchPool(e.target.value as RenewalPoolKey)}
                  className="min-h-8 bg-transparent text-[11px] font-medium text-slate-700 outline-none"
                >
                  <option value="必签">必签</option>
                  <option value="可控">可控</option>
                  <option value="参与">参与</option>
                </select>
                <button type="button" disabled={batchSaving} onClick={() => void handleBatchSavePool()} className="oa-btn-subtle min-h-8 px-2 text-[11px]">
                  <Save className="h-3 w-3 text-[#2356D8]" />{batchSaving ? '保存中' : `批量保存 (${selectedItems.length})`}
                </button>
              </div>
            )}
            {subView === 'ledger' && selectedItems.length >= 2 && (
              <button type="button" onClick={() => onOpenMerge(selectedItems)} className="oa-btn-brand h-7 px-2.5 text-[11.5px]">
                <GitMerge className="h-3.5 w-3.5" />合并商机 ({selectedItems.length})
              </button>
            )}
            <button aria-expanded={advOpen} type="button" onClick={() => setAdvOpen((v) => !v)} className={`oa-btn-filter min-h-8 px-2.5 text-[11.5px] ${advOpen || advCount > 0 ? 'is-on' : ''}`}>
              <SlidersHorizontal className="h-3 w-3" /><span>高级筛选</span>
              {advCount > 0 && <span className="oa-filter-cnt">{advCount}</span>}
            </button>
            {advCount > 0 && (
              <button type="button" onClick={resetAdv} className="oa-btn-ghost h-7 px-2 text-xs" title="重置高级筛选">
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <AnimatePresence initial={false}>
          {advOpen && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }} className="overflow-hidden border-t border-[#EDF2F7] bg-[#FAFBFD]">
              <div className={`grid grid-cols-2 gap-2 px-3.5 py-2.5 text-xs sm:grid-cols-4 ${channelEnabled ? 'xl:grid-cols-7' : 'lg:grid-cols-5'}`}>
                {channelEnabled && (
                  <>
                    <select aria-label="渠道伙伴" value={channelId} onChange={(e) => setChannelId(e.target.value)} className="oa-input h-8 py-0 text-xs">
                      <option value="全部">全部渠道伙伴</option>
                      {snapshot.channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <select aria-label="渠道等级" value={channelLevel} onChange={(e) => setChannelLevel(e.target.value)} className="oa-input h-8 py-0 text-xs">
                      <option value="全部">渠道等级：全部</option>
                      {channelLevelOptions.map((lv) => <option key={lv} value={lv}>{lv}</option>)}
                    </select>
                  </>
                )}
                <input aria-label="原合同号" value={origContractNo} onChange={(e) => setOrigContractNo(e.target.value)} placeholder="原合同号" className="oa-input h-8 py-0 text-xs" />
                <input aria-label="原厂订单号" value={vendorOrderNo} onChange={(e) => setVendorOrderNo(e.target.value)} placeholder="原厂订单号" className="oa-input h-8 py-0 text-xs" />
                <input aria-label="设备 SN 码" value={snCode} onChange={(e) => setSnCode(e.target.value)} placeholder="设备 SN 码" className="oa-input h-8 py-0 text-xs" />
                <select aria-label="客户归属" value={isOrphan} onChange={(e) => setIsOrphan(e.target.value as 'all' | 'yes' | 'no')} className="oa-input h-8 py-0 text-xs">
                  <option value="all">孤儿客户：全部</option>
                  <option value="yes">仅孤儿客户</option>
                  <option value="no">非孤儿客户</option>
                </select>
                <select aria-label="去年续费情况" value={renewedLastYear} onChange={(e) => setRenewedLastYear(e.target.value as 'all' | 'yes' | 'no')} className="oa-input h-8 py-0 text-xs">
                  <option value="all">去年续费：全部</option>
                  <option value="yes">去年已续费</option>
                  <option value="no">去年未续费</option>
                </select>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </SurfaceCard>

      {subView === 'coverage' ? (
        <div aria-busy={refreshState === 'loading'} className={`grid grid-cols-1 gap-3.5 ${channelEnabled ? 'lg:grid-cols-12' : ''}`}>
          <SurfaceCard
            title="覆盖率与 4 阶段推进分布"
            icon={<BarChart3 className="h-3.5 w-3.5" />}
            tone="brand"
            className={channelEnabled ? 'lg:col-span-5' : ''}
            extra={<span className="text-xs font-bold tabular-nums text-[#2356D8]">已覆盖 {coverageAnalysis.coverageRatePct}%</span>}
          >
            <div className="grid grid-cols-3 divide-x divide-[#EDF2F7] pb-3.5 text-center tabular-nums">
              <div className="px-1">
                <div className="text-[11px] text-slate-500">已覆盖在保</div>
                <div className="mt-1 text-base font-bold text-[#0F8A5F]">{coverageAnalysis.coveredCount} 单</div>
              </div>
              <div className="px-1">
                <div className="text-[11px] text-slate-500">待覆盖提醒</div>
                <div className="mt-1 text-base font-bold text-[#D97706]">{coverageAnalysis.uncoveredCount} 单</div>
              </div>
              <div className="px-1">
                <div className="text-[11px] text-slate-500">7天未更新</div>
                <div className="mt-1 text-base font-bold text-[#DC2626]">{coverageAnalysis.staleCount} 单</div>
              </div>
            </div>
            <div className="space-y-2.5 border-t border-[#EDF2F7] pt-3.5 text-xs">
              {coverageAnalysis.stageBreakdown.map((st) => (
                <div key={st.stage} className="space-y-1 [&>div:last-child]:!flex">
                  <div className="flex items-center justify-between tabular-nums">
                    <span className="font-semibold text-slate-800">{st.stage}</span>
                    <span className="text-slate-500">
                      {st.count} 单 · {amountMasked ? '—' : `¥${st.amountWan.toFixed(1)}万`} ({st.sharePct}%)
                    </span>
                  </div>
                  <ProgressBar
                    value={st.sharePct}
                    tone={st.stage === '合同签约' ? 'emerald' : st.stage === '输单' ? 'rose' : st.stage === '项目报价' ? 'brand' : 'amber'}
                    showLabel={false}
                    widthClass="w-full"
                  />
                </div>
              ))}
            </div>
          </SurfaceCard>

          {channelEnabled && (
            <SurfaceCard
              title="渠道覆盖与续费金额排行"
              icon={<Building2 className="h-3.5 w-3.5" />}
              tone="emerald"
              className="lg:col-span-7"
              noPadding
            >
              <div className="overflow-x-auto">
                <table className="oa-table w-full min-w-[460px] text-xs">
                  <thead>
                    <tr>
                      <th className="py-2.5 pl-4 pr-3">渠道伙伴</th>
                      <th className="px-3 py-2.5 text-right">续费商机</th>
                      <th className="px-3 py-2.5 text-right">覆盖进度</th>
                      <th className="py-2.5 pl-3 pr-4 text-right">续费金额</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF2F7]">
                    {coverageAnalysis.topChannels.length === 0 ? (
                      <tr><td colSpan={4} className="py-8"><EmptyState title="暂无渠道覆盖数据" /></td></tr>
                    ) : (
                      coverageAnalysis.topChannels.map((ch) => (
                        <tr
                          key={ch.channelId}
                          onClick={() => {
                            setChannelId(ch.channelId);
                            setSubView('ledger');
                          }}
                          className="oa-row cursor-pointer"
                        >
                          <td className="py-2.5 pl-4 pr-3 font-medium text-slate-900"><button type="button" className="rounded text-left hover:text-[#2356D8]" title={`查看${ch.channelName}的续费台账`}>{ch.channelName}</button></td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{ch.coveredCount} / {ch.totalCount}</td>
                          <td className="w-36 px-3 py-2.5">
                            <div className="flex items-center justify-end gap-2">
                              <ProgressBar value={ch.coverageRatePct} tone={ch.coverageRatePct >= 80 ? 'emerald' : 'brand'} showLabel={false} widthClass="w-20" />
                              <span className="w-9 text-right font-semibold tabular-nums text-slate-700">{ch.coverageRatePct}%</span>
                            </div>
                          </td>
                          <td className="py-2.5 pl-3 pr-4 text-right font-bold tabular-nums text-[#2356D8]">
                            {amountMasked ? '—' : `¥${ch.amountWan.toFixed(1)}万`}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </SurfaceCard>
          )}
        </div>
      ) : (
      <DataTableCard className="!mx-0 !my-0">
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {snapshot.items.length === 0 ? (
            <div className="py-8">{emptyLedger}</div>
          ) : (
            snapshot.items.map((item) => (
              <div key={item.id} onClick={() => onOpenDetail(item, 'info')} className={`cursor-pointer space-y-2 px-4 py-3 ${item.staleDays >= 10 ? 'bg-rose-50/25' : 'bg-white'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(item.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => onToggleSelect(item.id)}
                      aria-label={`选择 ${item.code}`}
                      className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-[#2356D8]"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <VendorLogo brand={item.brand} size="xs" variant="glyph" />
                        <button type="button" aria-haspopup="dialog" className="rounded text-left line-clamp-2 break-all text-sm font-semibold text-slate-900">{item.customer}</button>
                      </div>
                      {channelEnabled && (
                        <div className="mt-0.5 truncate text-xs text-slate-500">{item.channelName}</div>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 font-bold tabular-nums text-[#2356D8]">
                    {amountMasked ? '—' : `¥${(item.amount / 10000).toFixed(1)}万`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                  <StatusBadge value={item.autoStage === '合同签约' ? '合同签约' : item.autoStage === '输单' ? '丢单' : item.pool} />
                  <span className="font-semibold text-slate-700">{item.autoStage} {item.stagePct}%</span>
                  {item.staleDays >= 7 && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626]">
                      未更新 {item.staleDays} 天
                    </span>
                  )}
                  {item.isOrphanCustomer && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">孤儿客户</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">覆盖 {item.coverageCount} 次</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDetail(item, 'service');
                      }}
                      className="inline-flex min-h-8 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200"
                    >
                      <Wrench className="h-2.5 w-2.5" />服务 {item.serviceCount} 次
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={item.daysToExpiry < 0 ? 'font-semibold text-[#DC2626]' : 'text-slate-500'}>
                      {item.daysToExpiry < 0 ? `过保${Math.abs(item.daysToExpiry)}天` : `剩${item.daysToExpiry}天`}
                    </span>
                    {item.isPublicSea && (
                      <button
                        type="button"
                        disabled={claimingId === item.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleClaim(item);
                        }}
                        className="inline-flex min-h-8 items-center gap-1 whitespace-nowrap rounded-md bg-[#0F8A5F] px-2 text-[10.5px] font-semibold text-white disabled:opacity-50"
                      >
                        <UserPlus className="h-3 w-3" />{claimingId === item.id ? '认领中...' : '认领'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
        <div role="region" tabIndex={0} aria-label="续费台账" aria-busy={refreshState === 'loading'} className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1060px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#FAFBFD] text-[11.5px] font-semibold text-slate-500">
                <th className="w-9 px-3 py-2.5 text-center">选</th>
                <th className="px-3 py-2.5">预警 / 商机</th>
                <th className="px-3 py-2.5">原合同号 / SN</th>
                {channelEnabled && <th className="px-3 py-2.5">渠道名称</th>}
                <th className="px-3 py-2.5">{channelEnabled ? '终端客户' : '客户名称'}</th>
                <th className="px-3 py-2.5">推进阶段</th>
                <th className="px-3 py-2.5">覆盖与服务</th>
                <th className="px-3 py-2.5 text-right">金额 / 到期日</th>
                <th className="px-3.5 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2F7]">
              {snapshot.items.length === 0 ? (
                <tr><td colSpan={channelEnabled ? 9 : 8} className="py-8">{emptyLedger}</td></tr>
              ) : (
                snapshot.items.map((item) => (
                  <tr key={item.id} className={`transition-colors hover:bg-[#F5F8FF]/70 ${item.staleDays >= 10 ? 'bg-rose-50/25' : 'bg-white'}`}>
                    <td className="px-3 py-3 text-center">
                      <input type="checkbox" checked={selectedIds.includes(item.id)} onChange={() => onToggleSelect(item.id)} aria-label={`选择 ${item.code}`} className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8]" />
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button type="button" onClick={() => onOpenDetail(item, 'info')} className="font-mono text-[11.5px] font-semibold text-[#2356D8] hover:underline">{item.code}</button>
                        {item.staleDays >= 7 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#DC2626] ring-1 ring-inset ring-rose-200">
                            <AlertTriangle className="h-2.5 w-2.5" />未更新 {item.staleDays} 天
                          </span>
                        )}
                        {item.isOrphanCustomer && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#B45309]">孤儿客户</span>}
                      </div>
                      <div className="mt-0.5 max-w-[210px] truncate text-[11.5px] text-slate-700" title={item.title}>{item.title}</div>
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] tabular-nums">
                      <div className="font-semibold text-slate-800">{item.origContractNo}</div>
                      <div className="mt-0.5 text-slate-400">{item.snCode || item.vendorOrderNo}</div>
                    </td>
                    {channelEnabled && (
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="max-w-[155px] truncate font-medium text-slate-800" title={item.channelName}>{item.channelName}</span>
                        </div>
                        <span className="mt-0.5 inline-block rounded bg-[#EEF3FF] px-1.5 text-[10px] font-medium text-[#1D46B8]">{item.channelLevel}</span>
                      </td>
                    )}
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <VendorLogo brand={item.brand} size="xs" variant="glyph" />
                        <span className="max-w-[150px] truncate font-semibold text-slate-900" title={item.customer}>{item.customer}</span>
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-slate-400">{item.productLine} · {item.owner}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-1.5">
                        <StatusBadge value={item.autoStage === '合同签约' ? '合同签约' : item.autoStage === '输单' ? '丢单' : item.pool} />
                        <span className="text-[11px] font-semibold tabular-nums text-slate-700">{item.autoStage} {item.stagePct}%</span>
                      </div>
                      <div className="mt-1 w-24">
                        <ProgressBar value={item.stagePct} tone={item.autoStage === '合同签约' ? 'emerald' : item.autoStage === '输单' ? 'rose' : 'brand'} showLabel={false} widthClass="w-full" />
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                          <MailCheck className="h-3 w-3" />已覆盖 {item.coverageCount} 次
                        </span>
                        <button type="button" onClick={() => onOpenDetail(item, 'service')} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200 transition hover:bg-emerald-100">
                          <Wrench className="h-2.5 w-2.5" />服务 {item.serviceCount} 次
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      <div className="font-bold text-slate-900">{amountMasked ? '—' : `¥${(item.amount / 10000).toFixed(1)}万`}</div>
                      <div className={`mt-0.5 text-[10.5px] ${item.daysToExpiry < 0 ? 'font-semibold text-[#DC2626]' : item.daysToExpiry <= 30 ? 'font-semibold text-[#D97706]' : 'text-slate-400'}`}>
                        {item.expiryDate} ({item.daysToExpiry < 0 ? `过保${Math.abs(item.daysToExpiry)}天` : `剩${item.daysToExpiry}天`})
                      </div>
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {item.isPublicSea && (
                          <button type="button" disabled={claimingId === item.id} onClick={() => void handleClaim(item)} className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg bg-[#0F8A5F] px-2 text-[11px] font-semibold text-white transition hover:bg-[#0B714D] disabled:opacity-50">
                            <UserPlus className="h-3 w-3" />{claimingId === item.id ? '认领中...' : '认领'}
                          </button>
                        )}
                        <button type="button" onClick={() => onOpenDetail(item, 'info')} className="oa-btn-ghost h-7 px-2.5 text-[11px]">推进详情</button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </DataTableCard>
      )}
    </div>
  );
};
