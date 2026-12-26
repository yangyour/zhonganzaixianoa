import React, { useEffect, useMemo, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Cpu,
  FileEdit,
  FileText,
  GitMerge,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { RingGauge } from '@/components/ui/DataVizKit';
import {
  AvatarChip,
  FilterPillGroup,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
} from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { RENEWAL_CHECK_LABELS } from '@/mock/hubSeedData';
import {
  buildRenewalBoardSnapshot,
  confirmRenewalWinApi,
  listRenewalBoard,
  scanExpiringRenewals,
  updateRenewalPoolOrStage,
  type RenewalBoardData,
  type RenewalExpiryFilter,
  type RenewalItemView,
  type RenewalPoolKey,
} from '@/services/api/operation.api';
import { API_MODE } from '@/services/http';
import { useOAStore, WORKFLOW_TEMPLATES } from '@/store/OAStoreContext';

const RENEW_COLUMNS: {
  key: RenewalPoolKey;
  label: string;
  dot: string;
  topAccent: string;
  headerBg: string;
  accentText: string;
  badgeCls: string;
}[] = [
  {
    key: '必签',
    label: '必签续费池',
    dot: 'bg-[#0F8A5F]',
    topAccent: 'border-t-2 border-t-[#0F8A5F]',
    headerBg: 'bg-emerald-50/45 hover:bg-emerald-50/75',
    accentText: 'text-[#0F8A5F]',
    badgeCls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
  },
  {
    key: '可控',
    label: '可控续费池',
    dot: 'bg-[#2356D8]',
    topAccent: 'border-t-2 border-t-[#2356D8]',
    headerBg: 'bg-[#EEF3FF]/50 hover:bg-[#EEF3FF]/85',
    accentText: 'text-[#1D46B8]',
    badgeCls: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
  },
  {
    key: '参与',
    label: '参与跟进池',
    dot: 'bg-[#D97706]',
    topAccent: 'border-t-2 border-t-[#D97706]',
    headerBg: 'bg-amber-50/45 hover:bg-amber-50/75',
    accentText: 'text-[#B45309]',
    badgeCls: 'bg-amber-50 text-[#B45309] ring-amber-200/80',
  },
];

const RENEW_STAGE_PRESETS = [
  { label: '初谈摸底', progress: 30 },
  { label: '方案报价', progress: 60 },
  { label: '预算锁定', progress: 85 },
] as const;

export const RenewProjectBoardPage: React.FC = () => {
  const {
    getVisibleHubRows,
    visibleAssets,
    toggleRenewalCheck,
    confirmRenewalWin,
    autoGenerateExpiringRenewals,
    updateHubRow,
    openStartWorkflow,
    pushToast,
  } = useOAStore();

  const renewRows = getVisibleHubRows('renewProject');
  const salesContracts = getVisibleHubRows('salesContracts');

  const [expiryFilter, setExpiryFilter] = useState<RenewalExpiryFilter>('全部');
  const [brandFilter, setBrandFilter] = useState<string>('全部');
  const [expandedCol, setExpandedCol] = useState<RenewalPoolKey>('必签');
  const [keyword, setKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteDirty, setNoteDirty] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [remoteBoard, setRemoteBoard] = useState<RenewalBoardData | null>(null);

  const localBoard = useMemo(
    () =>
      buildRenewalBoardSnapshot(
        {
          expiryFilter,
          brand: brandFilter,
          keyword,
        },
        {
          renewRows,
          assets: visibleAssets,
          salesContracts,
        }
      ),
    [expiryFilter, brandFilter, keyword, renewRows, visibleAssets, salesContracts]
  );

  // remote 模式下同步服务端续费三栏快照，异常时无感回退本地计算结果
  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteBoard(null);
      return;
    }
    const controller = new AbortController();
    listRenewalBoard(
      { expiryFilter, brand: brandFilter, keyword },
      { renewRows, assets: visibleAssets, salesContracts },
      controller.signal
    )
      .then((res) => {
        if (res.source === 'remote') {
          setRemoteBoard(res.data);
        } else {
          setRemoteBoard(null);
        }
      })
      .catch(() => {
        // 取消或异常时保持本地数据
      });
    return () => controller.abort();
  }, [expiryFilter, brandFilter, keyword, renewRows, visibleAssets, salesContracts]);

  const board = remoteBoard ?? localBoard;

  // 清除筛选后不可见的勾选项
  useEffect(() => {
    const visibleIdSet = new Set(board.items.map((i) => i.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => visibleIdSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [board.items]);

  const fullItemMap = useMemo(() => {
    const all = buildRenewalBoardSnapshot({}, { renewRows, assets: visibleAssets, salesContracts });
    return new Map<string, RenewalItemView>(all.items.map((item) => [item.id, item]));
  }, [renewRows, visibleAssets, salesContracts]);

  const activeItem = activeId ? fullItemMap.get(activeId) || null : null;

  useEffect(() => {
    if (activeItem) {
      setNoteDraft(activeItem.extra);
      setNoteDirty(false);
    }
  }, [activeItem?.id, activeItem?.extra]);

  const hasActiveFilter = expiryFilter !== '全部' || brandFilter !== '全部' || keyword.trim() !== '';

  const resetFilters = () => {
    setExpiryFilter('全部');
    setBrandFilter('全部');
    setKeyword('');
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleMovePool = async (item: RenewalItemView, nextPool: RenewalPoolKey) => {
    if (item.pool === nextPool) return;
    updateHubRow('renewProject', item.id, { status: nextPool });
    await updateRenewalPoolOrStage(item.id, { status: nextPool });
    pushToast(`已将 ${item.code} 调入「${nextPool}」续费池`, 'info');
  };

  const handleStageProgress = async (item: RenewalItemView, progress: number, label: string) => {
    if (item.isWon) return;
    updateHubRow('renewProject', item.id, { progress });
    await updateRenewalPoolOrStage(item.id, { progress });
    pushToast(`${item.code} 阶段已更新为「${label}」(${progress}%)`, 'success');
  };

  const handleToggleCheck = async (item: RenewalItemView, idx: number) => {
    const nextChecks = [...item.renewalChecks];
    nextChecks[idx] = !nextChecks[idx];
    toggleRenewalCheck(item.id, idx);
    await updateRenewalPoolOrStage(item.id, { renewalChecks: nextChecks });
  };

  const handleSaveNote = async () => {
    if (!activeItem) return;
    const clean = noteDraft.trim();
    updateHubRow('renewProject', activeItem.id, { extra: clean });
    await updateRenewalPoolOrStage(activeItem.id, { extra: clean });
    setNoteDirty(false);
    pushToast('续费跟进备注已保存', 'success');
  };

  const handleScanExpiring = async () => {
    if (scanning) return;
    setScanning(true);
    try {
      await scanExpiringRenewals({ renewRows, assets: visibleAssets, salesContracts });
      autoGenerateExpiringRenewals();
    } finally {
      setScanning(false);
    }
  };

  const handleConfirmWin = async (item: RenewalItemView) => {
    const ok = confirmRenewalWin(item.id);
    if (ok) {
      await confirmRenewalWinApi(item.id, {
        renewalChecks: item.renewalChecks,
        amount: item.amount,
      });
    }
  };

  const openRenewChangeWorkflow = (item: RenewalItemView) => {
    const tpl =
      WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_renew_change') ||
      WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_renew') ||
      WORKFLOW_TEMPLATES[0];
    setActiveId(null);
    const traceParts = [
      `续费单号：${item.code}`,
      item.originalContractCode ? `原合同号：${item.originalContractCode}` : '',
      item.snCode ? `设备 SN：${item.snCode}` : '',
      `原到期日：${item.expiryDate}`,
    ].filter(Boolean);
    openStartWorkflow(tpl, {
      title: `${item.title} 续费变更申请`,
      customerName: item.customer,
      amount: item.amount,
      remark: traceParts.join(' | '),
    });
  };

  const openRenewMergeWorkflow = (targets: RenewalItemView[]) => {
    const tpl =
      WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_project_merge') ||
      WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_renew') ||
      WORKFLOW_TEMPLATES[0];
    setActiveId(null);

    if (targets.length === 0) {
      openStartWorkflow(tpl, {
        title: '存量维保续费项目合并申请',
        remark: '请选择同一客户或关联维保包进行合并核算与统一签约。',
      });
      return;
    }

    const totalAmt = targets.reduce((s, t) => s + t.amount, 0);
    const primaryCustomer = targets[0].customer;
    const customerNames = Array.from(new Set(targets.map((t) => t.customer)));
    const detailLines = targets
      .map(
        (t) =>
          `${t.code}（${t.brand}${t.snCode ? ` · SN:${t.snCode}` : ''}${
            t.originalContractCode ? ` · 原合同:${t.originalContractCode}` : ''
          } · ¥${(t.amount / 10000).toFixed(1)}万）`
      )
      .join('；');

    openStartWorkflow(tpl, {
      title:
        targets.length > 1
          ? `${primaryCustomer} ${targets.length} 项维保续费合并申请`
          : `${targets[0].title} 续费合并申请`,
      customerName: primaryCustomer,
      amount: totalAmt,
      remark: `合并续费清单（${customerNames.join('、')}）：${detailLines}`,
    });
  };

  const openPriceApprovalWorkflow = (item: RenewalItemView) => {
    const tpl =
      WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_price_approval') || WORKFLOW_TEMPLATES[0];
    setActiveId(null);
    openStartWorkflow(tpl, {
      title: `${item.title} 续费价格审批`,
      customerName: item.customer,
      amount: item.amount,
      remark: `续费单号：${item.code}${
        item.originalContractCode ? ` | 原合同：${item.originalContractCode}` : ''
      }${item.snCode ? ` | SN：${item.snCode}` : ''}`,
    });
  };

  const renderExpiryChip = (days: number, compact = false) => {
    if (days < 0) {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-[#DC2626] ring-1 ring-inset ring-rose-200">
          {!compact && <AlertTriangle className="h-3 w-3 shrink-0" />}
          {compact ? `过保${Math.abs(days)}天` : `已过保 ${Math.abs(days)} 天`}
        </span>
      );
    }
    if (days <= 30) {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200">
          {!compact && <CalendarClock className="h-3 w-3 shrink-0" />}
          剩 {days} 天
        </span>
      );
    }
    if (days <= 60) {
      return (
        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
          剩 {days} 天
        </span>
      );
    }
    return (
      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium tabular-nums text-slate-600">
        剩 {days} 天
      </span>
    );
  };

  const verifiedPct =
    board.metrics.totalCount > 0
      ? Math.round((board.metrics.verifiedCount / board.metrics.totalCount) * 100)
      : 0;

  return (
    <PageShell>
      {/* 顶部 4 栏续费核心经营指标带 */}
      <MetricBand cols={4}>
        <MetricTile
          label="在途续费总额"
          value={`¥${(board.metrics.totalAmount / 10000).toFixed(1)}`}
          unit={`万 · ${board.metrics.totalCount} 单`}
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="临期与已过保预警"
          value={board.metrics.urgentCount}
          unit={`项（过保 ${board.metrics.expiredCount} · 30天内 ${board.metrics.within30Count}）`}
          icon={<CalendarClock className="h-3.5 w-3.5" />}
          tone={board.metrics.expiredCount > 0 ? 'rose' : board.metrics.urgentCount > 0 ? 'amber' : 'emerald'}
          onClick={() =>
            setExpiryFilter((cur) =>
              cur === '已过保' ? '30天内' : cur === '30天内' ? '全部' : '已过保'
            )
          }
        />
        <MetricTile
          label="续费金额留存率"
          value={`${board.metrics.retainRatePct}%`}
          unit={`去年 ¥${(board.metrics.lastYearAmount / 10000).toFixed(1)}万`}
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={Math.min(100, board.metrics.retainRatePct)}
        />
        <MetricTile
          label="续签核验齐备"
          value={`${board.metrics.verifiedCount}/${board.metrics.totalCount}`}
          unit={`已转合同 ${board.metrics.wonCount} 单`}
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone={verifiedPct >= 80 ? 'emerald' : 'amber'}
          progress={verifiedPct}
        />
      </MetricBand>

      {/* 单行筛选与操作工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FilterPillGroup
            layoutId="renew-expiry-pills"
            value={expiryFilter}
            onChange={(v) => setExpiryFilter(v as RenewalExpiryFilter)}
            options={[
              { value: '全部', label: '全部到期窗', count: board.expiryCounts.all },
              { value: '已过保', label: '已过保', count: board.expiryCounts.expired },
              { value: '30天内', label: '30天内', count: board.expiryCounts.within30 },
              { value: '60天内', label: '60天内', count: board.expiryCounts.within60 },
              { value: '90天内', label: '90天内', count: board.expiryCounts.within90 },
            ]}
          />
          {board.brands.length > 1 && (
            <select
              aria-label="按原厂品牌筛选"
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              className="oa-input h-[30px] w-auto py-0.5 text-xs"
            >
              <option value="全部">全部原厂</option>
              {board.brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          )}
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="oa-btn-ghost h-[30px] px-2 text-xs"
              title="重置筛选"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜客户、续费号、SN 或原合同号..."
            widthClass="w-56"
          />
          <button
            type="button"
            onClick={() => {
              const chosen = board.items.filter((i) => selectedIds.includes(i.id));
              openRenewMergeWorkflow(chosen);
            }}
            className={`h-8 text-xs ${
              selectedIds.length > 0
                ? 'inline-flex items-center gap-1.5 rounded-lg border border-[#93B4FD] bg-[#EEF3FF] px-3 font-semibold text-[#1D46B8] transition hover:bg-[#E0E9FF]'
                : 'oa-btn-ghost'
            }`}
          >
            <GitMerge className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>合并申请{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}</span>
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={handleScanExpiring}
            className="oa-btn-ghost h-8 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#0F8A5F] ${scanning ? 'animate-spin' : ''}`} />
            <span>扫描90天到期</span>
            {board.metrics.unclaimedExpiringAssetsCount > 0 && (
              <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                +{board.metrics.unclaimedExpiringAssetsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_renew') || WORKFLOW_TEMPLATES[0];
              openStartWorkflow(tpl);
            }}
            className="oa-btn-brand h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            发起续费
          </button>
        </div>
      </FilterToolbar>

      {/* 必签 / 可控 / 参与 三栏同屏水平弹簧手风琴工作台 */}
      <LayoutGroup id="renew-pool-accordion">
        <div className="flex flex-col gap-3.5 px-4 pb-6 pt-3.5 lg:px-6 xl:flex-row xl:items-stretch">
          {RENEW_COLUMNS.map((col) => {
            const poolGroup = board.pools[col.key];
            const isExpanded = expandedCol === col.key;

            return (
              <motion.section
                layout
                transition={{ type: 'spring', stiffness: 380, damping: 34 }}
                key={col.key}
                className={`flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${col.topAccent} ${
                  isExpanded
                    ? 'xl:min-w-0 xl:flex-1'
                    : 'xl:w-[272px] xl:shrink-0 2xl:w-[300px]'
                }`}
              >
                {/* 栏顶条：点击平滑展开为主工作区 */}
                <button
                  type="button"
                  onClick={() => setExpandedCol(col.key)}
                  className={`flex w-full items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-3 text-left transition-colors ${col.headerBg}`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${col.dot}`} />
                      <h2 className={`truncate text-[13.5px] font-bold ${col.accentText}`}>
                        {col.label}
                      </h2>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold tabular-nums ring-1 ring-inset ${col.badgeCls}`}
                      >
                        {poolGroup.count} 单
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11.5px] tabular-nums text-slate-600">
                      <span className="font-bold text-slate-900">
                        ¥{(poolGroup.amount / 10000).toFixed(1)} 万
                      </span>
                      {poolGroup.sharePct > 0 && (
                        <span className="text-[10.5px] text-slate-400">占比 {poolGroup.sharePct}%</span>
                      )}
                      {poolGroup.urgentCount > 0 && (
                        <span className="text-[10.5px] font-semibold text-[#DC2626]">
                          临期 {poolGroup.urgentCount}
                        </span>
                      )}
                    </div>
                  </div>

                  {!isExpanded && (
                    <span className="hidden shrink-0 items-center gap-0.5 rounded-md bg-white/90 px-2 py-0.5 text-[10.5px] font-medium text-slate-500 ring-1 ring-slate-200/80 xl:inline-flex">
                      展开
                      <ChevronRight className="h-3 w-3" />
                    </span>
                  )}
                </button>

                {/* 单层白卡细分割线列表（杜绝容器套容器） */}
                <div className="flex-1 divide-y divide-[#EDF2F7]">
                  {poolGroup.items.length === 0 ? (
                    <div className="px-4 py-12 text-center text-xs text-slate-400">
                      当前筛选下暂无{col.key}续费项目
                    </div>
                  ) : isExpanded ? (
                    poolGroup.items.map((item) => {
                      const checked = selectedIds.includes(item.id);
                      return (
                        <div
                          key={item.id}
                          onClick={() => setActiveId(item.id)}
                          className={`group flex cursor-pointer items-start gap-3 px-4 py-3.5 text-xs transition-colors ${
                            checked ? 'bg-[#EEF3FF]/50' : 'hover:bg-[#F8FAFC]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={`勾选 ${item.title}`}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => toggleSelect(item.id)}
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-[#CBD5E1] accent-[#2356D8]"
                          />

                          <div className="min-w-0 flex-1">
                            {/* 第一行：标题 + 到期预警 + 已转合同 */}
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="truncate text-[13.5px] font-semibold text-slate-900 group-hover:text-[#2356D8]"
                                title={item.title}
                              >
                                {item.title}
                              </span>
                              {renderExpiryChip(item.daysToExpiry)}
                              {item.isWon && (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                                  <CheckCircle2 className="h-3 w-3" />
                                  已转续约合同
                                </span>
                              )}
                            </div>

                            {/* 第二行：客户 + 原厂矢量标 + 续签次数 */}
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px] text-slate-500">
                              <span className="truncate font-medium text-slate-700">
                                {item.customer}
                              </span>
                              <VendorLogo brand={item.brand} size="xs" variant="pill" />
                              <span className="tabular-nums text-slate-400">
                                第 {item.renewCount} 次续签
                              </span>
                              <span className="tabular-nums text-slate-400">
                                到期 {item.expiryDate}
                              </span>
                            </div>

                            {/* 第三行：续费单号 + 设备 SN + 原合同号追溯 */}
                            <div className="mt-2 flex flex-wrap items-center gap-1.5">
                              <CodeChip
                                value={item.code}
                                onCopied={(v) => pushToast(`已复制单号 ${v}`, 'info')}
                              />
                              {item.snCode && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                  <span className="text-slate-400">SN</span>
                                  <CodeChip
                                    value={item.snCode}
                                    onCopied={(v) => pushToast(`已复制设备 SN ${v}`, 'info')}
                                  />
                                </span>
                              )}
                              {item.originalContractCode && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                                  <span className="text-slate-400">原合同</span>
                                  <CodeChip
                                    value={item.originalContractCode}
                                    onCopied={(v) => pushToast(`已复制原合同号 ${v}`, 'info')}
                                  />
                                </span>
                              )}
                              {item.matchedAsset && (
                                <span className="truncate text-[11px] text-slate-500">
                                  {item.matchedAsset.spec} ×{item.matchedAsset.qty}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* 右侧：金额 + 同比 + 负责人 + 核验进度 + 快捷发起变更 */}
                          <div className="flex shrink-0 flex-col items-end gap-2">
                            <div className="text-right">
                              <div className="text-[15px] font-bold leading-none tabular-nums text-[#2356D8]">
                                ¥{(item.amount / 10000).toFixed(1)}万
                              </div>
                              <div className="mt-1 flex items-center justify-end gap-1 text-[10.5px] tabular-nums text-slate-400">
                                <span>去年 ¥{(item.lastYearPremium / 10000).toFixed(1)}万</span>
                                {item.retentionDeltaPct !== null && (
                                  <span
                                    className={`font-semibold ${
                                      item.retentionDeltaPct >= 0
                                        ? 'text-[#0F8A5F]'
                                        : 'text-[#DC2626]'
                                    }`}
                                  >
                                    {item.retentionDeltaPct >= 0
                                      ? `+${item.retentionDeltaPct}%`
                                      : `${item.retentionDeltaPct}%`}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <AvatarChip name={item.owner} showName size="sm" />
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${
                                  item.checksDone === 2
                                    ? 'bg-emerald-50 text-[#0F8A5F]'
                                    : 'bg-amber-50 text-[#B45309]'
                                }`}
                              >
                                核验 {item.checksDone}/2
                              </span>
                              <ProgressBar value={item.progress} widthClass="w-12" />
                            </div>

                            <div
                              className="flex items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => openRenewChangeWorkflow(item)}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-[#E2E8F0] transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                              >
                                <FileEdit className="h-3 w-3" />
                                变更
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const peers = board.items.filter(
                                    (p) => p.customer === item.customer
                                  );
                                  openRenewMergeWorkflow(peers.length > 1 ? peers : [item]);
                                }}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-[#E2E8F0] transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                              >
                                <GitMerge className="h-3 w-3" />
                                合并
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    /* 折叠栏紧凑高密度视图 */
                    poolGroup.items.map((item) => (
                      <div
                        key={item.id}
                        onClick={() => setActiveId(item.id)}
                        className="cursor-pointer px-3.5 py-2.5 text-xs transition-colors hover:bg-[#F8FAFC]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <VendorLogo brand={item.brand} size="xs" />
                            <span className="truncate font-semibold text-slate-900" title={item.title}>
                              {item.title}
                            </span>
                          </div>
                          {renderExpiryChip(item.daysToExpiry, true)}
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-slate-500">{item.customer}</span>
                          <span className="shrink-0 font-bold tabular-nums text-[#2356D8]">
                            ¥{(item.amount / 10000).toFixed(1)}万
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[10.5px] text-slate-400 tabular-nums">
                          <span className="truncate font-mono">
                            {item.originalContractCode || item.code}
                          </span>
                          <span
                            className={
                              item.checksDone === 2
                                ? 'font-semibold text-[#0F8A5F]'
                                : 'text-[#B45309]'
                            }
                          >
                            核验 {item.checksDone}/2
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </motion.section>
            );
          })}
        </div>
      </LayoutGroup>

      {/* 续费详情、设备 SN 与原合同追溯抽屉 */}
      <Drawer
        open={Boolean(activeItem)}
        onClose={() => setActiveId(null)}
        title={activeItem?.title || ''}
        subtitle={activeItem ? `${activeItem.code} · ${activeItem.customer}` : ''}
        badge={
          activeItem ? (
            <div className="flex items-center gap-1.5">
              <VendorLogo brand={activeItem.brand} size="xs" variant="pill" />
              <StatusBadge value={activeItem.pool} />
            </div>
          ) : undefined
        }
        tone={
          activeItem?.isWon
            ? 'emerald'
            : (activeItem?.daysToExpiry ?? 45) < 0
            ? 'rose'
            : (activeItem?.daysToExpiry ?? 45) <= 30
            ? 'amber'
            : 'brand'
        }
        widthClass="max-w-2xl"
        footer={
          activeItem ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(['必签', '可控', '参与'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => handleMovePool(activeItem, tier)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      activeItem.pool === tier
                        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                        : 'border-[#E2E8F0] bg-white text-slate-600 hover:bg-[#F7F9FC]'
                    }`}
                  >
                    {tier}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openRenewChangeWorkflow(activeItem)}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  <FileEdit className="h-3.5 w-3.5" />
                  续费变更
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const peers = board.items.filter((p) => p.customer === activeItem.customer);
                    openRenewMergeWorkflow(peers.length > 1 ? peers : [activeItem]);
                  }}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  合并申请
                </button>
                <button
                  type="button"
                  onClick={() => openPriceApprovalWorkflow(activeItem)}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  价格审批
                </button>
                {!activeItem.isWon ? (
                  <button
                    type="button"
                    onClick={() => handleConfirmWin(activeItem)}
                    className="oa-btn-brand h-8 px-3 text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    确认续签
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F8A5F]">
                    <CheckCircle2 className="h-4 w-4" />
                    已转续约合同
                  </span>
                )}
              </div>
            </div>
          ) : null
        }
      >
        {activeItem && (
          <div className="space-y-4 text-xs">
            {/* 续费金额与推进进度 */}
            <DrawerSection>
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  <RingGauge
                    value={activeItem.progress}
                    size={64}
                    strokeWidth={6}
                    color={activeItem.isWon ? '#0F8A5F' : '#2356D8'}
                    subLabel="进度"
                  />
                  <div>
                    <div className="text-[11px] font-medium text-slate-400">本次预估续费额</div>
                    <div className="mt-0.5 text-lg font-bold tabular-nums text-[#2356D8]">
                      ¥{activeItem.amount.toLocaleString('zh-CN')}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] tabular-nums text-slate-500">
                      <span>去年 ¥{activeItem.lastYearPremium.toLocaleString('zh-CN')}</span>
                      {activeItem.retentionDeltaPct !== null && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                            activeItem.retentionDeltaPct >= 0
                              ? 'bg-emerald-50 text-[#0F8A5F]'
                              : 'bg-rose-50 text-[#DC2626]'
                          }`}
                        >
                          {activeItem.retentionDeltaPct >= 0
                            ? `+${activeItem.retentionDeltaPct}%`
                            : `${activeItem.retentionDeltaPct}%`}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {!activeItem.isWon && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {RENEW_STAGE_PRESETS.map((st) => {
                      const active = activeItem.progress === st.progress;
                      return (
                        <button
                          key={st.label}
                          type="button"
                          onClick={() => handleStageProgress(activeItem, st.progress, st.label)}
                          className={`rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium tabular-nums transition ${
                            active
                              ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#93B4FD]'
                              : 'bg-[#F8FAFC] text-slate-600 ring-1 ring-inset ring-[#E2E8F0] hover:bg-[#F1F5F9]'
                          }`}
                        >
                          {st.label} · {st.progress}%
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </DrawerSection>

            {/* 设备 SN 与原合同号追溯 */}
            <DrawerSection
              title="设备 SN 与原合同追溯"
              icon={<Cpu className="h-3.5 w-3.5" />}
              tone="brand"
            >
              <DrawerKvGrid
                cols={2}
                items={[
                  {
                    label: '续费单号',
                    value: (
                      <CodeChip
                        value={activeItem.code}
                        onCopied={(v) => pushToast(`已复制 ${v}`, 'info')}
                      />
                    ),
                  },
                  {
                    label: '原销售合同号',
                    value: activeItem.originalContractCode ? (
                      <CodeChip
                        value={activeItem.originalContractCode}
                        onCopied={(v) => pushToast(`已复制原合同号 ${v}`, 'info')}
                      />
                    ) : (
                      <span className="text-slate-400">待关联合同</span>
                    ),
                  },
                  {
                    label: '在保设备 SN',
                    value: activeItem.snCode ? (
                      <CodeChip
                        value={activeItem.snCode}
                        onCopied={(v) => pushToast(`已复制 SN ${v}`, 'info')}
                      />
                    ) : (
                      <span className="text-slate-400">待关联 SN</span>
                    ),
                  },
                  {
                    label: '维保到期日',
                    value: (
                      <span className="inline-flex flex-wrap items-center gap-1.5 tabular-nums">
                        <span>{activeItem.expiryDate}</span>
                        {renderExpiryChip(activeItem.daysToExpiry)}
                      </span>
                    ),
                  },
                  {
                    label: '原合同名称',
                    value: (
                      <span className="text-slate-700">
                        {activeItem.originalContractName || '历史存量维保合同'}
                      </span>
                    ),
                  },
                  {
                    label: '设备规格与数量',
                    value: activeItem.matchedAsset ? (
                      <span className="tabular-nums text-slate-800">
                        {activeItem.matchedAsset.productName}（{activeItem.matchedAsset.spec} ×
                        {activeItem.matchedAsset.qty}）
                      </span>
                    ) : (
                      <span className="text-slate-500">{activeItem.brand} 在保维保包</span>
                    ),
                  },
                  {
                    label: '原维保周期',
                    value: (
                      <span className="tabular-nums text-slate-600">
                        {activeItem.matchedAsset
                          ? `${activeItem.matchedAsset.serviceStart} 至 ${activeItem.matchedAsset.serviceEnd}`
                          : `到期日 ${activeItem.expiryDate}`}
                      </span>
                    ),
                  },
                  {
                    label: '续费负责人 / 续签轮次',
                    value: (
                      <span className="inline-flex items-center gap-2">
                        <AvatarChip name={activeItem.owner} showName size="sm" />
                        <span className="tabular-nums text-slate-400">
                          第 {activeItem.renewCount} 次
                        </span>
                      </span>
                    ),
                  },
                ]}
              />
            </DrawerSection>

            {/* 续签前核验（单层细分割线清单） */}
            <DrawerSection
              title="续签前核验"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              tone="amber"
              noPadding
              badge={
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                    activeItem.checksDone === 2
                      ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-emerald-200'
                      : 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                  }`}
                >
                  {activeItem.checksDone}/2
                </span>
              }
            >
              <div className="divide-y divide-[#EDF2F7]">
                {RENEWAL_CHECK_LABELS.map((label, idx) => {
                  const checked = Boolean(activeItem.renewalChecks[idx]);
                  return (
                    <label
                      key={label}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition-colors ${
                        checked ? 'bg-emerald-50/35 text-slate-900' : 'bg-white hover:bg-[#F8FAFC]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleCheck(activeItem, idx)}
                          className="h-4 w-4 accent-[#0F8A5F]"
                        />
                        <span className="font-medium text-slate-800">{label}</span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                          checked
                            ? 'bg-emerald-50 text-[#0F8A5F]'
                            : 'bg-amber-50 text-[#B45309]'
                        }`}
                      >
                        {checked ? '已核验' : '待核验'}
                      </span>
                    </label>
                  );
                })}
              </div>
            </DrawerSection>

            {/* 续费跟进策略与备注 */}
            <DrawerSection
              title="续费跟进备注"
              icon={<FileText className="h-3.5 w-3.5" />}
              tone="brand"
              extra={
                noteDirty ? (
                  <button
                    type="button"
                    onClick={handleSaveNote}
                    className="oa-btn-brand h-7 px-2.5 text-[11px]"
                  >
                    保存备注
                  </button>
                ) : undefined
              }
            >
              <textarea
                rows={3}
                value={noteDraft}
                onChange={(e) => {
                  setNoteDraft(e.target.value);
                  setNoteDirty(true);
                }}
                placeholder="记录客户续约预算进度、价格诉求或设备增减说明..."
                className="oa-input w-full resize-none text-xs leading-relaxed"
              />
            </DrawerSection>
          </div>
        )}
      </Drawer>
    </PageShell>
  );
};
