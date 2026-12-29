import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, Plus, RotateCcw } from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { ProjectLoanCreateModal } from '@/components/commerce/ProjectLoanCreateModal';
import { ProjectLoanDetailDrawer } from '@/components/commerce/ProjectLoanDetailDrawer';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { copyText } from '@/utils/copyText';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { listChannels } from '@/services/api/assetChannel.api';
import {
  advanceProjectLoanStage,
  listProjectLoanItems,
  listProjectLoans,
  PROJECT_LOAN_STAGES,
  type ProjectLoanItem,
  type ProjectLoanRecord,
  type ProjectLoanStage,
  type ProjectLoanType,
} from '@/services/api/projectLoan.api';
import { useOAStore } from '@/store/OAStoreContext';

const BRAND_OPTIONS = ['深信服', '华为', 'IP-guard', '长亭', '文亭', '天融信', '安恒'];
const CHANNEL_PRESETS = [
  '神州数码（深圳）系统集成有限公司',
  '广州云帆数科信息技术有限公司',
  '上海华信智联网络科技有限公司',
  '北京中科安盾系统工程有限公司',
  '成都锦程数安科技有限公司',
];

export const ProjectLoanBoardPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { user, hasPermission, pushToast } = useOAStore();
  const [viewMode, setViewMode] = useState<'overview' | 'items'>('overview');
  const [stageTab, setStageTab] = useState<ProjectLoanStage | '全部'>('全部');
  const [loanTypeFilter, setLoanTypeFilter] = useState<ProjectLoanType | '全部'>('全部');
  const [channelFilter, setChannelFilter] = useState('全部');
  const [brandFilter, setBrandFilter] = useState('全部');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [keyword, setKeyword] = useState(() => searchParams.get('q') || '');

  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [liveChannels, setLiveChannels] = useState<string[]>([]);
  const [loans, setLoans] = useState<ProjectLoanRecord[]>([]);
  const [allLoans, setAllLoans] = useState<ProjectLoanRecord[]>([]);
  const [loanItems, setLoanItems] = useState<ProjectLoanItem[]>([]);
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({ 全部: 0 });
  const [overdueCount, setOverdueCount] = useState(0);
  const [totalDepositHeld, setTotalDepositHeld] = useState(0);
  const [activeLoanId, setActiveLoanId] = useState<string | null>(() => searchParams.get('open'));
  const [createOpen, setCreateOpen] = useState(false);

  const canApprove = Boolean(user?.isAdmin || user?.permissions?.some((p: string) => p === 'commerce.loan:approve') || hasPermission('workflow:batchApprove'));

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setKeyword(q);
    const openId = searchParams.get('open');
    if (openId) setActiveLoanId(openId);
  }, [searchParams]);

  useEffect(() => {
    void listChannels({ pageSize: 200 })
      .then((res) => {
        if (res.items.length > 0) setLiveChannels(res.items.map((c) => c.name));
      })
      .catch(() => {});
  }, []);

  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [activeLoanOverride, setActiveLoanOverride] = useState<ProjectLoanRecord | null>(null);
  const reloadSeqRef = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++reloadSeqRef.current;
    setFailed(false);
    setLoading(true);
    try {
      const params = {
        stage: stageTab,
        loanType: loanTypeFilter,
        channelName: channelFilter,
        vendorBrand: brandFilter,
        onlyOverdue,
        keyword,
      };
      const [res, items] = await Promise.all([listProjectLoans(params), listProjectLoanItems(params)]);
      if (seq !== reloadSeqRef.current) return;
      setLoans(res.items);
      setAllLoans(res.allItems);
      setStageCounts(res.stageCounts);
      setOverdueCount(res.overdueCount);
      setTotalDepositHeld(res.totalDepositHeld);
      setLoanItems(items);
    } catch (err) {
      if (seq === reloadSeqRef.current) {
        setFailed(true);
        pushToast(err instanceof Error ? err.message : '加载项目借测数据失败', 'error');
      }
    } finally {
      if (seq === reloadSeqRef.current) setLoading(false);
    }
  }, [stageTab, loanTypeFilter, channelFilter, brandFilter, onlyOverdue, keyword, pushToast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const activeLoan = useMemo(() => {
    if (!activeLoanId) return null;
    return allLoans.find((l) => l.id === activeLoanId) || (activeLoanOverride?.id === activeLoanId ? activeLoanOverride : null);
  }, [allLoans, activeLoanId, activeLoanOverride]);

  const hasActiveFilter =
    stageTab !== '全部' ||
    loanTypeFilter !== '全部' ||
    channelFilter !== '全部' ||
    brandFilter !== '全部' ||
    onlyOverdue ||
    Boolean(keyword.trim());

  const resetFilters = () => {
    setStageTab('全部');
    setLoanTypeFilter('全部');
    setChannelFilter('全部');
    setBrandFilter('全部');
    setOnlyOverdue(false);
    setKeyword('');
  };

  const channelOptions = useMemo(() => {
    const set = new Set<string>(liveChannels.length > 0 ? liveChannels : CHANNEL_PRESETS);
    allLoans.forEach((l) => l.channelName && set.add(l.channelName));
    return ['全部', ...Array.from(set)];
  }, [allLoans, liveChannels]);

  const stageTabOptions = useMemo(
    () => [
      { value: '全部', label: '全部', count: stageCounts['全部'] || 0 },
      ...PROJECT_LOAN_STAGES.map((s) => ({ value: s, label: s, count: stageCounts[s] || 0 })),
    ],
    [stageCounts]
  );

  const copyChip = (value: string) => (
    <button type="button" title={`复制 ${value}`} aria-label={`复制 ${value}`}
      className="inline-flex min-w-0 max-w-full rounded-md hover:ring-1 hover:ring-[#C7D8FE]"
      onClick={async (event) => {
        event.stopPropagation();
        try {
          await copyText(value);
          pushToast(`已复制 ${value}`, 'info');
        } catch {
          pushToast('复制失败，请手动复制', 'warning');
        }
      }}>
      <CodeChip value={value} copyable={false} />
    </button>
  );
  const handleQuickAdvance = async (loan: ProjectLoanRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    if (advancingId) return;
    setAdvancingId(loan.id);
    try {
      const updated = await advanceProjectLoanStage(loan.id, { operatorName: user?.name || '周敏' });
      await reload();
      pushToast(`${loan.loanNo} 已推进至「${updated.stage}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '推进失败', 'error');
    } finally {
      setAdvancingId(null);
    }
  };

  return (
    <PageShell>
      {/* 一体化阶段分段与筛选控制条 */}
      <FilterToolbar className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <SegmentedTabs
              layoutId="loan-stage-tabs"
              value={stageTab}
              onChange={(v) => setStageTab(v as ProjectLoanStage | '全部')}
              options={stageTabOptions}
              className="!flex-nowrap w-max"
            />
          </div>
          <div className="flex shrink-0 items-center gap-3 text-xs tabular-nums">
            <span className="hidden text-slate-500 xl:inline">
              在途押金 <strong className="text-slate-900">¥{totalDepositHeld.toLocaleString()}</strong>
            </span>
            <span className="hidden text-slate-500 xl:inline">
              超期未还 <strong className={overdueCount > 0 ? 'text-[#DC2626]' : 'text-[#0F8A5F]'}>{overdueCount} 单</strong>
            </span>
            <button aria-haspopup="dialog" type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand min-h-9 whitespace-nowrap px-3 text-xs">
              <Plus className="h-3.5 w-3.5" />
              新增项目借测
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <SegmentedTabs
              layoutId="loan-view-mode"
              value={viewMode}
              onChange={(v) => setViewMode(v as 'overview' | 'items')}
              options={[
                { value: 'overview', label: '借测总览' },
                { value: 'items', label: '借测设备明细', count: loanItems.length },
              ]}
            />
            <select
              aria-label="借测类型"
              value={loanTypeFilter}
              onChange={(e) => setLoanTypeFilter(e.target.value as ProjectLoanType | '全部')}
              className="h-8 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white"
            >
              <option value="全部">全部类型</option>
              <option value="渠道借测">渠道借测</option>
              <option value="公司借测">公司借测</option>
            </select>
            <select
              aria-label="关联渠道"
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="h-8 max-w-[180px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white"
            >
              {channelOptions.map((c) => <option key={c} value={c}>{c === '全部' ? '全部渠道' : c}</option>)}
            </select>
            <select
              aria-label="原厂品牌"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="h-8 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white"
            >
              <option value="全部">全部品牌</option>
              {BRAND_OPTIONS.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <button
              type="button"
              aria-pressed={onlyOverdue}
              onClick={() => setOnlyOverdue((v) => !v)}
              className={`inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition ${
                onlyOverdue
                  ? 'border-rose-300 bg-rose-50 text-[#DC2626]'
                  : 'border-[#E2E8F0] bg-white text-slate-600 hover:border-rose-200 hover:text-[#DC2626]'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>仅看超期</span>
              {overdueCount > 0 && <span className="tabular-nums">({overdueCount})</span>}
            </button>
            {hasActiveFilter && (
              <button type="button" onClick={resetFilters} className="oa-btn-ghost h-8 px-2 text-xs" title="重置全部筛选">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex w-full sm:ml-auto sm:w-auto items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜借测单号 / 项目 / 渠道 / 客户"
              widthClass="w-full sm:w-56" className="w-full"
            />
          </div>
        </div>
      </FilterToolbar>

      {/* 数据主表（桌面表格 + 移动端紧凑卡片） */}
      <DataTableCard>
        {failed && (
          <div role="alert" className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-3 text-xs text-[#B45309]">
            借测记录未能更新
            <button type="button" onClick={() => void reload()} className="oa-btn-subtle min-h-8">重试</button>
          </div>
        )}
        {viewMode === 'overview' ? (
          <>
            <div className="divide-y divide-[#EDF2F7] md:hidden">
              {loading && loans.length === 0 ? (
                <div className="space-y-2 p-4">
                  <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
                  <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
                </div>
              ) : loans.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">暂无符合条件的项目借测记录{hasActiveFilter && <button type="button" onClick={resetFilters} className="mx-auto mt-3 block min-h-9 rounded-lg bg-[#EEF3FF] px-3 text-[#2356D8]">重置筛选</button>}</div>
              ) : (
                loans.map((loan) => (
                  <div key={loan.id} onClick={() => setActiveLoanId(loan.id)} className="cursor-pointer space-y-2 px-4 py-3 active:bg-[#F7F9FC]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <button type="button" aria-haspopup="dialog" className="block max-w-full rounded text-left hover:text-[#2356D8] truncate text-sm font-semibold text-slate-900">{loan.projectName}</button>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {copyChip(loan.loanNo)}
                          <VendorLogo brand={loan.vendorBrand} size="xs" variant="pill" />
                        </div>
                      </div>
                      <StatusBadge value={loan.stage} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      <span className="truncate">{loan.channelName}</span>
                      <span>·</span>
                      <span className="truncate">{loan.customerName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                      <div className="flex items-center gap-2">
                        <StatusBadge value={loan.testStatus} />
                        <span className="font-semibold text-slate-800">押金 ¥{loan.depositReceived.toLocaleString()}</span>
                      </div>
                      <span className={loan.overdueDays > 0 ? 'font-semibold text-[#DC2626]' : 'text-slate-500'}>
                        {loan.overdueDays > 0 ? `超期 ${loan.overdueDays} 天` : loan.expectedReturnDate}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="oa-table min-w-[1020px] w-full text-xs">
                <thead>
                  <tr>
                    <th className="py-2.5 pl-5 pr-3">借测单号与项目</th>
                    <th className="px-3 py-2.5">关联渠道 / 最终客户</th>
                    <th className="px-3 py-2.5">原厂品牌</th>
                    <th className="px-3 py-2.5">借测阶段</th>
                    <th className="px-3 py-2.5">测试 / 审批</th>
                    <th className="px-3 py-2.5 text-right">押金（已收/应收）</th>
                    <th className="px-3 py-2.5">预计归还</th>
                    <th className="px-3 py-2.5">负责人</th>
                    <th scope="col" className="sticky right-0 z-10 bg-[#F6F8FB] py-2.5 pl-3 pr-5 text-right shadow-[inset_1px_0_0_#E2E8F0]">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && loans.length === 0 ? (
                    <TableSkeletonRows cols={9} rows={5} />
                  ) : loans.length === 0 ? (
                    <TableEmptyState onReset={hasActiveFilter ? resetFilters : undefined} colSpan={9} title="暂无符合条件的项目借测记录" />
                  ) : (
                    loans.map((loan) => (
                      <tr key={loan.id} onClick={() => setActiveLoanId(loan.id)} className="oa-row group cursor-pointer">
                        <td className="max-w-[260px] py-3 pl-5 pr-3">
                          <button type="button" aria-haspopup="dialog" className="block max-w-full rounded text-left hover:text-[#2356D8] truncate font-semibold text-slate-900 group-hover:text-[#2356D8]" title={loan.projectName}>
                            {loan.projectName}
                          </button>
                          <div className="mt-1 flex items-center gap-1.5">
                            {copyChip(loan.loanNo)}
                            <span className="rounded bg-[#F3F6FA] px-1.5 py-0.5 text-[10.5px] font-medium text-slate-600">{loan.loanType}</span>
                          </div>
                        </td>
                        <td className="max-w-[230px] px-3 py-3">
                          <div className="truncate font-medium text-slate-800" title={loan.channelName}>{loan.channelName}</div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-500" title={loan.customerName}>{loan.customerName}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <VendorLogo brand={loan.vendorBrand} size="xs" variant="pill" />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <StatusBadge value={loan.stage} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge value={loan.testStatus} />
                            <StatusBadge value={loan.approvalStatus} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                          <div className="font-semibold text-slate-900">¥{loan.depositReceived.toLocaleString()}</div>
                          <div className="text-[11px] text-slate-400">应收 ¥{loan.depositRequired.toLocaleString()}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                          <div className={loan.overdueDays > 0 ? 'font-semibold text-[#DC2626]' : 'text-slate-700'}>
                            {loan.expectedReturnDate}
                          </div>
                          {loan.overdueDays > 0 ? (
                            <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                              <AlertTriangle className="h-3 w-3" />
                              超期 {loan.overdueDays} 天
                            </span>
                          ) : loan.isReturned ? (
                            <span className="text-[11px] text-[#0F8A5F]">已归还</span>
                          ) : (
                            <span className="text-[11px] text-slate-400">借用中</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          <AvatarChip name={loan.ownerName} showName size="sm" />
                        </td>
                        <td className="sticky right-0 z-[1] whitespace-nowrap bg-white py-3 pl-3 pr-5 text-right shadow-[inset_1px_0_0_#E2E8F0,-8px_0_10px_-9px_rgba(15,23,42,0.16)] group-hover:bg-[#F7FAFF]">
                          <div className="inline-flex items-center gap-1.5">
                            {loan.approvalStatus === '已通过' && loan.stage !== '完成' && (
                              <ActionPill
                                variant="neutral"
                                disabled={Boolean(advancingId)}
                                onClick={(e) => void handleQuickAdvance(loan, e)}
                              >
                                {advancingId === loan.id ? '推进中...' : '推进'}
                              </ActionPill>
                            )}
                            <ActionPill onClick={(e) => { e.stopPropagation(); setActiveLoanOverride(loan); setActiveLoanId(loan.id); }}>
                              详情
                            </ActionPill>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <>
            <div className="divide-y divide-[#EDF2F7] md:hidden">
              {loading && loanItems.length === 0 ? (
                <div className="space-y-2 p-4">
                  <div className="h-14 animate-pulse rounded-lg bg-slate-100" />
                  <div className="h-14 animate-pulse rounded-lg bg-slate-100" />
                </div>
              ) : loanItems.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">暂无借测设备明细{hasActiveFilter && <button type="button" onClick={resetFilters} className="mx-auto mt-3 block min-h-9 rounded-lg bg-[#EEF3FF] px-3 text-[#2356D8]">重置筛选</button>}</div>
              ) : (
                loanItems.map((it) => (
                  <div key={it.id} onClick={() => setActiveLoanId(it.loanId)} className="cursor-pointer space-y-1.5 px-4 py-3 active:bg-[#F7F9FC]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <VendorLogo brand={it.vendorBrand} size="xs" variant="pill" />
                          <button type="button" aria-haspopup="dialog" className="block max-w-full rounded text-left hover:text-[#2356D8] truncate text-sm font-semibold text-slate-900">{it.productName}</button>
                        </div>
                        <div className="mt-0.5 break-all font-mono text-[11px] text-slate-400">{it.productModel} · {it.loanNo}</div>
                      </div>
                      <StatusBadge value={it.warehouseStatus} />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 tabular-nums">
                      <span className="break-all">{it.snCode && it.snCode !== '待原厂分配' ? it.snCode : 'SN 待分配'}</span>
                      <span>{it.quantity} 台 · ¥{it.unitDeposit.toLocaleString()}/台</span>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="oa-table min-w-[960px] w-full text-xs">
                <thead>
                  <tr>
                    <th className="py-2.5 pl-5 pr-3">品牌与产品线</th>
                    <th className="px-3 py-2.5">设备名称 / 型号</th>
                    <th className="px-3 py-2.5">SN 码</th>
                    <th className="px-3 py-2.5">借测单与项目</th>
                    <th className="px-3 py-2.5">渠道 / 最终客户</th>
                    <th className="px-3 py-2.5 text-right">数量 / 押金</th>
                    <th className="px-3 py-2.5">仓管状态</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">预计归还</th>
                  </tr>
                </thead>
                <tbody>
                  {loading && loanItems.length === 0 ? (
                    <TableSkeletonRows cols={8} rows={5} />
                  ) : loanItems.length === 0 ? (
                    <TableEmptyState onReset={hasActiveFilter ? resetFilters : undefined} colSpan={8} title="暂无借测设备明细" />
                  ) : (
                    loanItems.map((it) => (
                      <tr key={it.id} onClick={() => setActiveLoanId(it.loanId)} className="oa-row cursor-pointer">
                        <td className="whitespace-nowrap py-3 pl-5 pr-3">
                          <VendorLogo brand={it.vendorBrand} size="xs" variant="pill" />
                          <div className="mt-0.5 text-[11px] text-slate-400">{it.productLine}</div>
                        </td>
                        <td className="px-3 py-3">
                          <button type="button" aria-haspopup="dialog" className="block max-w-full rounded text-left hover:text-[#2356D8] font-semibold text-slate-900">{it.productName}</button>
                          <div className="font-mono text-[11px] text-slate-400">{it.productModel}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3">
                          {it.snCode && it.snCode !== '待原厂分配' && it.snCode !== '待分配' ? (
                            copyChip(it.snCode)
                          ) : (
                            <span className="text-[11px] text-slate-400">待分配</span>
                          )}
                        </td>
                        <td className="max-w-[200px] px-3 py-3">
                          <div className="truncate font-medium text-slate-800">{it.projectName}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-400">{it.loanNo}</div>
                        </td>
                        <td className="max-w-[200px] px-3 py-3">
                          <div className="truncate text-slate-800">{it.channelName}</div>
                          <div className="truncate text-[11px] text-slate-400">{it.customerName}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                          <div className="font-semibold text-slate-900">{it.quantity} 台</div>
                          <div className="text-[11px] text-slate-500">¥{it.unitDeposit.toLocaleString()}/台</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={it.warehouseStatus} /></td>
                        <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right tabular-nums">
                          <div className={it.overdueDays && it.overdueDays > 0 ? 'font-semibold text-[#DC2626]' : 'text-slate-700'}>
                            {it.expectedReturnDate}
                          </div>
                          {it.overdueDays && it.overdueDays > 0 ? (
                            <span className="text-[10.5px] font-semibold text-[#DC2626]">超期 {it.overdueDays} 天</span>
                          ) : null}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
        <TableFooter
          total={viewMode === 'overview' ? allLoans.length : loanItems.length}
          filteredTotal={viewMode === 'overview' ? loans.length : loanItems.length}
          summaryMetrics={[
            { label: '在途押金', value: `¥${totalDepositHeld.toLocaleString()}`, tone: 'brand' },
            { label: '超期未还', value: `${overdueCount} 单`, tone: overdueCount > 0 ? 'rose' : 'emerald' },
          ]}
        />
      </DataTableCard>

      <ProjectLoanDetailDrawer
        loan={activeLoan}
        onClose={() => {
          setActiveLoanId(null);
          setActiveLoanOverride(null);
        }}
        onUpdated={(updated) => {
          setActiveLoanOverride(updated);
          void reload();
        }}
        onNotify={pushToast}
        operatorName={user?.name || '周敏'}
        canApprove={canApprove}
      />

      <ProjectLoanCreateModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        ownerName={user?.name || '陈志远'}
        onCreated={(created) => {
          void reload();
          setActiveLoanId(created.id);
          pushToast(`借测单 ${created.loanNo} 已创建`, 'success');
        }}
        onNotify={pushToast}
      />
    </PageShell>
  );
};
