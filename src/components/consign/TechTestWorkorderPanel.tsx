import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, FileText, Plus, RotateCcw } from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  CreateTestWorkorderModal,
  TestWorkorderReportModal,
} from '@/components/consign/TechTestWorkorderModals';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterPillGroup,
  FilterToolbar,
  SearchPillInput,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { listChannels } from '@/services/api/assetChannel.api';
import {
  advanceTestWorkorderStage,
  listTestWorkorders,
  TEST_WORKORDER_STAGES,
  type TechTestWorkorder,
  type TestWorkorderStage,
} from '@/services/api/projectLoan.api';
import { useOAStore } from '@/store/OAStoreContext';

const CHANNEL_OPTIONS = [
  '神州数码（深圳）系统集成有限公司',
  '广州云帆数科信息技术有限公司',
  '上海华信智联网络科技有限公司',
  '北京中科安盾系统工程有限公司',
  '成都锦程数安科技有限公司',
];

export const TechTestWorkorderPanel: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, isFeatureEnabled, pushToast } = useOAStore();
  const channelEnabled = isFeatureEnabled('basics.channel');
  const loanEnabled = isFeatureEnabled('commerce.loan');
  const [stageTab, setStageTab] = useState<TestWorkorderStage | '全部'>('全部');
  const [channelFilter, setChannelFilter] = useState('全部');
  const [productLineFilter, setProductLineFilter] = useState('全部');
  const [pmFilter, setPmFilter] = useState('全部');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [keyword, setKeyword] = useState(() => searchParams.get('q') || '');

  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [liveChannels, setLiveChannels] = useState<string[]>([]);
  const [rows, setRows] = useState<TechTestWorkorder[]>([]);
  const [allRows, setAllRows] = useState<TechTestWorkorder[]>([]);
  const [stageCounts, setStageCounts] = useState<Record<string, number>>({ 全部: 0 });
  const [overdueCount, setOverdueCount] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);
  const [reportRow, setReportRow] = useState<TechTestWorkorder | null>(null);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setKeyword(q);
  }, [searchParams]);

  useEffect(() => {
    void listChannels({ pageSize: 200 })
      .then((res) => {
        if (res.items.length > 0) setLiveChannels(res.items.map((c) => c.name));
      })
      .catch(() => {});
  }, []);

  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const reloadSeqRef = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++reloadSeqRef.current;
    setFailed(false);
    setLoading(true);
    try {
      const res = await listTestWorkorders({ stage: stageTab, onlyOverdue, keyword });
      if (seq !== reloadSeqRef.current) return;
      setAllRows(res.allItems);
      setStageCounts(res.stageCounts);
      setOverdueCount(res.overdueCount);
      setRows(
        res.items.filter((r) => {
          if (channelFilter !== '全部' && r.channelName !== channelFilter) return false;
          if (productLineFilter !== '全部' && r.productLine !== productLineFilter) return false;
          if (pmFilter !== '全部' && r.pmName !== pmFilter) return false;
          return true;
        })
      );
    } catch (err) {
      if (seq === reloadSeqRef.current) {
        setFailed(true);
        pushToast(err instanceof Error ? err.message : '加载技术测试工单失败', 'error');
      }
    } finally {
      if (seq === reloadSeqRef.current) setLoading(false);
    }
  }, [stageTab, channelFilter, productLineFilter, pmFilter, onlyOverdue, keyword, pushToast]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const stagePillOptions = useMemo(
    () => [
      { value: '全部', label: '全部', count: stageCounts['全部'] || 0 },
      ...TEST_WORKORDER_STAGES.map((s) => ({ value: s, label: s, count: stageCounts[s] || 0 })),
    ],
    [stageCounts]
  );

  const channels = useMemo(() => {
    const set = new Set<string>(liveChannels.length > 0 ? liveChannels : CHANNEL_OPTIONS);
    allRows.forEach((r) => r.channelName && set.add(r.channelName));
    return ['全部', ...Array.from(set)];
  }, [allRows, liveChannels]);

  const productLines = useMemo(() => {
    const set = new Set<string>();
    allRows.forEach((r) => r.productLine && set.add(r.productLine));
    return ['全部', ...Array.from(set)];
  }, [allRows]);

  const pmOptions = useMemo(() => {
    const set = new Set<string>();
    allRows.forEach((r) => r.pmName && set.add(r.pmName));
    return ['全部', ...Array.from(set)];
  }, [allRows]);

  const hasActiveFilter =
    stageTab !== '全部' ||
    channelFilter !== '全部' ||
    productLineFilter !== '全部' ||
    pmFilter !== '全部' ||
    onlyOverdue ||
    Boolean(keyword.trim());

  const resetFilters = () => {
    setStageTab('全部');
    setChannelFilter('全部');
    setProductLineFilter('全部');
    setPmFilter('全部');
    setOnlyOverdue(false);
    setKeyword('');
  };

  const handleQuickAdvance = async (row: TechTestWorkorder) => {
    if (advancingId) return;
    setAdvancingId(row.id);
    try {
      const updated = await advanceTestWorkorderStage(row.id, {});
      await reload();
      pushToast(`${row.code} 已推进至「${updated.stage}」`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '推进阶段失败', 'error');
    } finally {
      setAdvancingId(null);
    }
  };

  const totalActualDays = useMemo(
    () => Number(rows.reduce((s, r) => s + r.actualManDays, 0).toFixed(1)),
    [rows]
  );

  return (
    <div className="space-y-0">
      {/* 一体化 7 阶段与多维筛选控制条 */}
      <FilterToolbar className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <FilterPillGroup
              layoutId="tech-test-7stages"
              value={stageTab}
              onChange={(v) => setStageTab(v as TestWorkorderStage | '全部')}
              options={stagePillOptions}
              className="!flex-nowrap w-max"
            />
          </div>
          <button aria-haspopup="dialog" type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand min-h-9 shrink-0 whitespace-nowrap px-3 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新增测试工单
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {channelEnabled && (
              <select
                aria-label="按渠道筛选"
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                className="h-8 max-w-[190px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white"
              >
                {channels.map((c) => <option key={c} value={c}>{c === '全部' ? '全部关联渠道' : c}</option>)}
              </select>
            )}
            <select
              aria-label="按产品线筛选"
              value={productLineFilter}
              onChange={(e) => setProductLineFilter(e.target.value)}
              className="h-8 max-w-[150px] rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white"
            >
              {productLines.map((p) => <option key={p} value={p}>{p === '全部' ? '全部产品线' : p}</option>)}
            </select>
            <select
              aria-label="按项目经理筛选"
              value={pmFilter}
              onChange={(e) => setPmFilter(e.target.value)}
              className="h-8 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2 text-xs text-slate-700 outline-none focus:border-[#2356D8] focus:bg-white"
            >
              {pmOptions.map((m) => <option key={m} value={m}>{m === '全部' ? '全部项目经理' : `PM：${m}`}</option>)}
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
              <span>仅看超时</span>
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
              placeholder="搜测试单号 / 项目 / 产品线 / 工程师"
              widthClass="w-full sm:w-60" className="w-full"
            />
          </div>
        </div>
      </FilterToolbar>

      {/* 7 阶段技术测试工单总览表（桌面表格 + 移动端卡片） */}
      <DataTableCard>
        {failed && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-[#B45309]">
            技术测试工单未能更新
            <button type="button" onClick={() => void reload()} className="oa-btn-subtle min-h-8">重试</button>
          </div>
        )}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {loading && rows.length === 0 ? (
            <div className="space-y-2 p-4">
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
              <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
            </div>
          ) : rows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">暂无匹配的技术测试工单{hasActiveFilter && <button type="button" onClick={resetFilters} className="mx-auto mt-3 block min-h-9 rounded-lg bg-[#EEF3FF] px-3 text-[#2356D8]">重置筛选</button>}</div>
          ) : (
            rows.map((row) => (
              <div key={row.id} className="space-y-2 px-4 py-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="line-clamp-2 break-all text-sm font-semibold text-slate-900">{row.projectName}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      <VendorLogo brand={row.vendorBrand} size="xs" variant="pill" />
                      {loanEnabled && row.loanNo && (
                        <button
                          type="button"
                          aria-label={`查看借测单 ${row.loanNo}`}
                          onClick={() => navigate(`/application/commerce/loanContractsOverview?q=${encodeURIComponent(row.loanNo!)}`)}
                          className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#1D46B8]"
                        >
                          {row.loanNo}
                        </button>
                      )}
                      {row.isOverdue && (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#DC2626]">已超时</span>
                      )}
                    </div>
                  </div>
                  <StatusBadge value={row.stage} />
                </div>
                <div className="truncate text-[11px] text-slate-600">
                  {channelEnabled ? `${row.channelName} → ${row.customerName}` : row.customerName}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                  <span>PM：{row.pmName}</span>
                  <span>·</span>
                  <span>技术：{row.techOwner}</span>
                  <span>·</span>
                  <span>销售：{row.salesOwner}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                  <div className="flex items-center gap-2">
                    <StatusBadge value={row.testResult} />
                    <span className="font-semibold text-[#2356D8]">{row.actualManDays} / {row.plannedManDays} 人天</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {row.stage !== '完成' && (
                      <ActionPill variant="neutral" disabled={Boolean(advancingId)} onClick={() => void handleQuickAdvance(row)}>
                        {advancingId === row.id ? '推进中...' : '推进'}
                      </ActionPill>
                    )}
                    <ActionPill onClick={() => setReportRow(row)}>报告</ActionPill>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="oa-table min-w-[1100px] w-full text-xs">
            <thead>
              <tr>
                <th className="py-2.5 pl-5 pr-3">测试单号与项目</th>
                <th className="px-3 py-2.5">{channelEnabled ? '关联渠道 / 客户' : '关联客户'}</th>
                <th className="px-3 py-2.5">产品线</th>
                <th className="px-3 py-2.5">PM / 技术 · 销售 / 售前</th>
                <th className="px-3 py-2.5">当前阶段</th>
                <th className="px-3 py-2.5">测试结果 / 超时</th>
                <th className="px-3 py-2.5">计划 / 实际周期</th>
                <th className="px-3 py-2.5 text-right">投入人天</th>
                <th scope="col" className="sticky right-0 z-10 bg-[#F6F8FB] py-2.5 pl-3 pr-5 text-right shadow-[inset_1px_0_0_#E2E8F0]">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <TableSkeletonRows cols={9} rows={5} />
              ) : rows.length === 0 ? (
                <TableEmptyState onReset={hasActiveFilter ? resetFilters : undefined} colSpan={9} title="暂无匹配的技术测试工单" />
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="oa-row group">
                    <td className="max-w-[240px] py-3 pl-5 pr-3">
                      <div className="truncate font-semibold text-slate-900" title={row.projectName}>
                        {row.projectName}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <CodeChip value={row.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                        {loanEnabled && row.loanNo && (
                          <button
                            type="button"
                            aria-label={`查看借测单 ${row.loanNo}`}
                            onClick={() => navigate(`/application/commerce/loanContractsOverview?q=${encodeURIComponent(row.loanNo || '')}`)}
                            className="rounded bg-[#EEF3FF] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#1D46B8] transition hover:bg-[#DCE7FF]"
                            title="查看关联借测单"
                          >
                            {row.loanNo}
                          </button>
                        )}
                        {row.reportFileName && (
                          <span className="inline-flex items-center gap-0.5 text-[10.5px] text-[#0F8A5F]" title={row.reportFileName}>
                            <FileText className="h-3 w-3" />
                            报告
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="max-w-[210px] px-3 py-3">
                      {channelEnabled ? (
                        <>
                          <div className="truncate font-medium text-slate-800" title={row.channelName}>{row.channelName}</div>
                          <div className="mt-0.5 truncate text-[11px] text-slate-500" title={row.customerName}>{row.customerName}</div>
                        </>
                      ) : (
                        <div className="truncate font-medium text-slate-800" title={row.customerName}>{row.customerName}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <VendorLogo brand={row.vendorBrand} size="xs" variant="pill" />
                      <div className="mt-0.5 text-[11px] text-slate-500">{row.productLine}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <div className="flex items-center gap-2">
                        <AvatarChip name={row.pmName} showName size="sm" />
                        <span className="text-slate-300">/</span>
                        <AvatarChip name={row.techOwner} showName size="sm" />
                      </div>
                      <div className="mt-1 text-[10.5px] text-slate-400">
                        销售 {row.salesOwner || '—'} · 售前 {row.presalesOwner || '—'}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={row.stage} /></td>
                    <td className="whitespace-nowrap px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge value={row.testResult} />
                        {row.isOverdue && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200 tabular-nums">
                            <AlertTriangle className="h-3 w-3" />
                            超时 {row.overdueDays} 天
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-[11px] tabular-nums">
                      <div className="text-slate-600">计：{row.planStartDate} ~ {row.planEndDate}</div>
                      <div className="mt-0.5 text-slate-400">实：{row.actualStartDate || '未开始'} ~ {row.actualEndDate || '进行中'}</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                      <div className="font-bold text-[#2356D8]">{row.actualManDays} 人天</div>
                      <div className="text-[11px] text-slate-400">计划 {row.plannedManDays} 人天</div>
                    </td>
                    <td className="sticky right-0 z-[1] whitespace-nowrap bg-white py-3 pl-3 pr-5 text-right shadow-[inset_1px_0_0_#E2E8F0,-8px_0_10px_-9px_rgba(15,23,42,0.16)] group-hover:bg-[#F7FAFF]">
                      <div className="inline-flex items-center gap-1.5">
                        {row.stage !== '完成' && (
                          <ActionPill variant="neutral" onClick={() => void handleQuickAdvance(row)}>
                            <span className="inline-flex items-center gap-0.5">
                              推进 <ArrowRight className="h-3 w-3" />
                            </span>
                          </ActionPill>
                        )}
                        <ActionPill onClick={() => setReportRow(row)}>报告/人天</ActionPill>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={allRows.length}
          filteredTotal={rows.length}
          summaryMetrics={[
            { label: '实际投入人天', value: `${totalActualDays} 人天`, tone: 'brand' },
            { label: '超时工单', value: `${overdueCount} 单`, tone: overdueCount > 0 ? 'rose' : 'emerald' },
          ]}
        />
      </DataTableCard>

      <CreateTestWorkorderModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        defaultTechOwner={user?.name || '何志伟'}
        onCreated={(wo) => {
          void reload();
          pushToast(`测试工单 ${wo.code} 已创建`, 'success');
        }}
        onNotify={pushToast}
      />

      <TestWorkorderReportModal
        row={reportRow}
        onClose={() => setReportRow(null)}
        onUpdated={(wo) => {
          void reload();
          pushToast(`${wo.code} 已更新至「${wo.stage}」`, 'success');
        }}
        onNotify={pushToast}
      />
    </div>
  );
};
