import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Lock,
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
  DataTableCard,
  EmptyState,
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
  createEmptyRenewalBoardData,
  listRenewalBoard,
  scanExpiringRenewals,
  updateRenewalPoolOrStage,
  type RenewalBoardData,
  type RenewalExpiryFilter,
  type RenewalItemView,
  type RenewalPoolKey,
  type UpdateRenewalPayload,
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
    user,
    isFeatureEnabled,
    getVisibleHubRows,
    visibleAssets,
    toggleRenewalCheck,
    confirmRenewalWin,
    autoGenerateExpiringRenewals,
    updateHubRow,
    openStartWorkflow,
    pushToast,
  } = useOAStore();

  const renewRows = useMemo(() => getVisibleHubRows('renewProject'), [getVisibleHubRows]);
  const salesContracts = useMemo(() => getVisibleHubRows('salesContracts'), [getVisibleHubRows]);

  const [expiryFilter, setExpiryFilter] = useState<RenewalExpiryFilter>('全部');
  const [brandFilter, setBrandFilter] = useState<string>('全部');
  const [expandedCol, setExpandedCol] = useState<RenewalPoolKey>('必签');
  const [keyword, setKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [amountDraft, setAmountDraft] = useState<string | null>(null);
  const [savingAmount, setSavingAmount] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteDirty, setNoteDirty] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [confirmingWin, setConfirmingWin] = useState(false);
  const [remoteBoard, setRemoteBoard] = useState<RenewalBoardData | null>(null);
  const [forbiddenReason, setForbiddenReason] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [cachedActiveItem, setCachedActiveItem] = useState<RenewalItemView | null>(null);

  const emptyBoard = useMemo(() => createEmptyRenewalBoardData(), []);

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

  const fallbackCtxRef = useRef({
    renewRows,
    assets: visibleAssets,
    salesContracts,
  });
  fallbackCtxRef.current = {
    renewRows,
    assets: visibleAssets,
    salesContracts,
  };

  // remote 模式下同步服务端续费三栏快照；遇 403 权限受限时严禁降级展示本地静态他人 Mock 续费单
  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteBoard(null);
      setForbiddenReason(null);
      return;
    }
    const controller = new AbortController();
    listRenewalBoard(
      { expiryFilter, brand: brandFilter, keyword },
      fallbackCtxRef.current,
      controller.signal
    )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          setForbiddenReason(null);
          setRemoteBoard(res.data);
        } else if (res.source === 'forbidden' || res.forbidden) {
          setForbiddenReason(res.fallbackReason || '请联系管理员开通续费管理查看权限');
          setRemoteBoard(createEmptyRenewalBoardData());
        } else {
          setForbiddenReason('续费项目加载失败，请刷新重试');
          setRemoteBoard(createEmptyRenewalBoardData());
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setForbiddenReason('续费项目加载失败，请刷新重试');
        setRemoteBoard(createEmptyRenewalBoardData());
      });
    return () => controller.abort();
  }, [expiryFilter, brandFilter, keyword, refreshNonce, user?.id]);

  const board = API_MODE === 'remote' ? (remoteBoard ?? emptyBoard) : localBoard;
  const amountMasked = Boolean(board.metrics.amountMasked);

  // 清除筛选后不可见的勾选项
  useEffect(() => {
    const visibleIdSet = new Set(board.items.map((i) => i.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => visibleIdSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [board.items]);

  const boardItemMap = useMemo(() => {
    const map = new Map<string, RenewalItemView>();
    if (API_MODE !== 'remote') {
      localBoard.items.forEach((item) => map.set(item.id, item));
    }
    board.items.forEach((item) => map.set(item.id, item));
    return map;
  }, [board.items, localBoard.items]);

  const activeItem = activeId
    ? boardItemMap.get(activeId) || (API_MODE !== 'remote' && cachedActiveItem?.id === activeId ? cachedActiveItem : null)
    : null;

  useEffect(() => {
    if (activeItem) {
      setCachedActiveItem(activeItem);
      setNoteDraft(activeItem.extra);
      setNoteDirty(false);
    } else if (!activeId) {
      setCachedActiveItem(null);
    }
  }, [activeId, activeItem?.id, activeItem?.extra]);

  useEffect(() => {
    setAmountDraft(null);
  }, [activeId, user?.id]);

  const patchRemoteItem = (id: string, updater: (item: RenewalItemView) => RenewalItemView) => {
    setRemoteBoard((prev) => {
      if (!prev) return prev;
      const nextItems = prev.items.map((it) => (it.id === id ? updater(it) : it));
      const totalAmount = nextItems.reduce((sum, i) => sum + i.amount, 0);
      const buildPool = (key: RenewalPoolKey) => {
        const poolItems = nextItems.filter((i) => i.pool === key);
        const poolAmount = poolItems.reduce((sum, i) => sum + i.amount, 0);
        return {
          key,
          items: poolItems,
          count: poolItems.length,
          amount: poolAmount,
          sharePct:
            prev.metrics.amountMasked || totalAmount <= 0
              ? 0
              : Math.round((poolAmount / totalAmount) * 100),
          urgentCount: poolItems.filter((i) => i.daysToExpiry <= 30).length,
        };
      };
      return {
        ...prev,
        items: nextItems,
        pools: {
          必签: buildPool('必签'),
          可控: buildPool('可控'),
          参与: buildPool('参与'),
        },
        metrics: {
          ...prev.metrics,
          totalCount: nextItems.length,
          totalAmount,
          verifiedCount: nextItems.filter((i) => i.checksDone === 2).length,
          wonCount: nextItems.filter((i) => i.isWon).length,
        },
      };
    });
  };

  const copyInlineCode = (e: React.MouseEvent, value: string, label: string) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(value).catch(() => {});
    pushToast(`已复制${label} ${value}`, 'info');
  };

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

  const updating = useRef(new Set<string>());
  const [savingNote, setSavingNote] = useState(false);
  const persist = async (item: RenewalItemView, patch: UpdateRenewalPayload) => {
    if (API_MODE !== 'remote') return true;
    if (updating.current.has(item.id)) {
      pushToast('请等待本次保存完成', 'info');
      return false;
    }
    updating.current.add(item.id);
    try {
      const res = await updateRenewalPoolOrStage(item.id, patch);
      if (res.source !== 'remote' || res.data.id !== item.id) {
        pushToast('保存未确认，请刷新核对后重试', 'warning');
        return false;
      }
      setRefreshNonce(n => n + 1);
      return true;
    } finally {
      updating.current.delete(item.id);
    }
  };

  const saveAmount = async (item: RenewalItemView) => {
    if (item.amountMasked || item.isWon || amountDraft === null || savingAmount) return;
    const value = amountDraft.trim();
    if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(value) || Number(value) >= 1e16) {
      pushToast('请填写续费金额，最多两位小数', 'warning');
      return;
    }
    setSavingAmount(true);
    try {
      const amount = Number(value);
      if (!await persist(item, { amount })) return;
      patchRemoteItem(item.id, (cur) => ({ ...cur, amount }));
      setAmountDraft(null);
      pushToast('续费金额已保存', 'success');
    } finally {
      setSavingAmount(false);
    }
  };

  const handleMovePool = async (item: RenewalItemView, nextPool: RenewalPoolKey) => {
    if (item.pool === nextPool || item.isWon || !await persist(item, { status: nextPool })) return;
    if (API_MODE === 'remote') patchRemoteItem(item.id, cur => ({ ...cur, pool: nextPool }));
    else updateHubRow('renewProject', item.id, { status: nextPool });
    pushToast(`已调入「${nextPool}」续费池`, 'info');
  };

  const handleStageProgress = async (item: RenewalItemView, progress: number, label: string) => {
    if (item.isWon || !await persist(item, { progress })) return;
    if (API_MODE === 'remote') patchRemoteItem(item.id, cur => ({ ...cur, progress }));
    else updateHubRow('renewProject', item.id, { progress });
    pushToast(`阶段已更新为「${label}」`, 'success');
  };

  const handleToggleCheck = async (item: RenewalItemView, idx: number) => {
    const nextChecks = [...item.renewalChecks];
    nextChecks[idx] = !nextChecks[idx];
    if (item.isWon || !await persist(item, { renewalChecks: nextChecks })) return;
    if (API_MODE === 'remote') {
      patchRemoteItem(item.id, cur => ({
        ...cur, renewalChecks: nextChecks, checksDone: nextChecks.filter(Boolean).length,
      }));
    } else toggleRenewalCheck(item.id, idx);
  };

  const handleSaveNote = async () => {
    if (!activeItem || savingNote) return;
    const clean = noteDraft.trim();
    setSavingNote(true);
    try {
      if (!await persist(activeItem, { extra: clean })) return;
      if (API_MODE === 'remote') patchRemoteItem(activeItem.id, cur => ({ ...cur, extra: clean }));
      else updateHubRow('renewProject', activeItem.id, { extra: clean });
      setNoteDirty(false);
      pushToast('续费跟进备注已保存', 'success');
    } finally {
      setSavingNote(false);
    }
  };

  const handleScanExpiring = async () => {
    if (scanning) return;
    setScanning(true);
    try {
      const res = await scanExpiringRenewals({
        renewRows,
        assets: visibleAssets,
        salesContracts,
      });
      if (API_MODE === 'remote' && res.source === 'remote') {
        const created = res.data.createdCount || 0;
        pushToast(
          created > 0
            ? `已扫描并新增 ${created} 条 90 天到期续费单`
            : '90 天内到期在保设备均已纳入续费池',
          created > 0 ? 'success' : 'info'
        );
        setRefreshNonce((n) => n + 1);
      } else if (API_MODE === 'remote') {
        pushToast('扫描未完成，请重试', 'warning');
      } else {
        autoGenerateExpiringRenewals();
      }
    } finally {
      setScanning(false);
    }
  };

  const handleConfirmWin = async (item: RenewalItemView) => {
    if (confirmingWin || updating.current.has(item.id)) return;
    if (API_MODE === 'remote' && amountDraft !== null) {
      pushToast('请先保存续费金额', 'warning');
      return;
    }
    if (API_MODE === 'remote' && !item.amountMasked && item.amount <= 0 && isFeatureEnabled('commerce.salesContract')) {
      pushToast('请先填写大于零的续费金额', 'warning');
      return;
    }
    if (!item.renewalChecks.every(Boolean)) {
      const missing = RENEWAL_CHECK_LABELS.filter((_, i) => !item.renewalChecks[i]);
      pushToast(`请先核实「${missing[0]}」，再确认续签`, 'warning');
      return;
    }

    if (API_MODE === 'remote' && remoteBoard) {
      setConfirmingWin(true);
      try {
        const res = await confirmRenewalWinApi(item.id, {
          renewalChecks: item.renewalChecks,
        });
        if (res.source === 'remote') {
          patchRemoteItem(item.id, (cur) => ({
            ...cur,
            pool: '必签',
            progress: 100,
            isWon: true,
            renewalContractCode: res.data.contractCode,
            renewalChecks: [true, true],
            checksDone: 2,
          }));
          setRefreshNonce((n) => n + 1);
          pushToast(
            res.data.contractCode
              ? `续签确认成功，已生成续约合同 ${res.data.contractCode}`
              : '续签核验通过，已确认续约成单',
            'success'
          );
        } else {
          pushToast(res.fallbackReason || '确认续签失败，请稍后重试', 'warning');
        }
      } finally {
        setConfirmingWin(false);
      }
      return;
    }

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
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-[#DC2626]">
          {!compact && <AlertTriangle className="h-3 w-3 shrink-0" />}
          {compact ? `过保${Math.abs(days)}天` : `已过保 ${Math.abs(days)} 天`}
        </span>
      );
    }
    if (days <= 30) {
      return (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold tabular-nums text-[#B45309]">
          {!compact && <CalendarClock className="h-3 w-3 shrink-0" />}
          剩 {days} 天
        </span>
      );
    }
    if (days <= 60) {
      return (
        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#1D46B8]">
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
          label="续费总额"
          value={
            forbiddenReason || amountMasked
              ? '—'
              : `¥${(board.metrics.totalAmount / 10000).toFixed(1)}`
          }
          unit={
            forbiddenReason
              ? '权限受限'
              : amountMasked
              ? `权限脱敏 · ${board.metrics.totalCount} 单`
              : `万 · ${board.metrics.totalCount} 单`
          }
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="brand"
          highlight
        />
        <MetricTile
          label="临期与已过保预警"
          value={forbiddenReason ? '—' : board.metrics.urgentCount}
          unit={
            forbiddenReason
              ? '权限受限'
              : `项（过保 ${board.metrics.expiredCount} · 30天内 ${board.metrics.within30Count}）`
          }
          icon={<CalendarClock className="h-3.5 w-3.5" />}
          tone={
            forbiddenReason
              ? 'slate'
              : board.metrics.expiredCount > 0
              ? 'rose'
              : board.metrics.urgentCount > 0
              ? 'amber'
              : 'emerald'
          }
          onClick={
            forbiddenReason
              ? undefined
              : () =>
                  setExpiryFilter((cur) =>
                    cur === '已过保' ? '30天内' : cur === '30天内' ? '全部' : '已过保'
                  )
          }
        />
        <MetricTile
          label="续费金额留存率"
          value={forbiddenReason || amountMasked || !board.metrics.lastYearAmount ? '—' : `${board.metrics.retainRatePct}%`}
          unit={
            forbiddenReason
              ? '权限受限'
              : amountMasked
              ? '权限脱敏'
              : board.metrics.lastYearAmount ? `去年 ¥${(board.metrics.lastYearAmount / 10000).toFixed(1)}万` : '暂无上年对比'
          }
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={
            forbiddenReason || amountMasked || !board.metrics.lastYearAmount
              ? undefined
              : Math.min(100, board.metrics.retainRatePct)
          }
        />
        <MetricTile
          label="续签核验齐备"
          value={forbiddenReason ? '—' : `${board.metrics.verifiedCount}/${board.metrics.totalCount}`}
          unit={forbiddenReason ? '权限受限' : `已续签 ${board.metrics.wonCount} 单`}
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone={forbiddenReason ? 'slate' : verifiedPct >= 80 ? 'emerald' : 'amber'}
          progress={forbiddenReason ? undefined : verifiedPct}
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
            placeholder="搜客户 / 续费号 / SN"
            widthClass="w-56"
          />
          <button
            type="button"
            disabled={Boolean(forbiddenReason)}
            onClick={() => {
              const chosen = board.items.filter((i) => selectedIds.includes(i.id));
              openRenewMergeWorkflow(chosen);
            }}
            className={`h-8 text-xs disabled:cursor-not-allowed disabled:opacity-45 ${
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
            disabled={scanning || Boolean(forbiddenReason)}
            onClick={handleScanExpiring}
            className="oa-btn-ghost h-8 text-xs disabled:cursor-not-allowed disabled:opacity-45"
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
            disabled={Boolean(forbiddenReason)}
            onClick={() => {
              const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_renew') || WORKFLOW_TEMPLATES[0];
              openStartWorkflow(tpl);
            }}
            className="oa-btn-brand h-8 px-3.5 text-xs disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus className="h-3.5 w-3.5" />
            发起续费
          </button>
        </div>
      </FilterToolbar>

      {/* 必签 / 可控 / 参与 三栏同屏水平弹簧手风琴工作台（权限受限时展示清晰空态，绝不泄露他人数据） */}
      {forbiddenReason ? (
        <DataTableCard>
          <EmptyState
            icon={<Lock className="h-5 w-5 text-slate-400" />}
            title="暂无续费看板访问权限"
            description={forbiddenReason}
          />
        </DataTableCard>
      ) : (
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
                        {amountMasked ? '权限脱敏' : `¥${(poolGroup.amount / 10000).toFixed(1)} 万`}
                      </span>
                      {!amountMasked && poolGroup.sharePct > 0 && (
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
                            checked ? 'bg-[#EEF3FF]/45' : 'hover:bg-[#F8FAFC]'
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
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F]">
                                  <CheckCircle2 className="h-3 w-3" />
                                  {item.renewalContractCode ? '已转续约合同' : '已续签'}
                                </span>
                              )}
                            </div>

                            {/* 第二行：客户 + 扁平原厂矢量标 + 续签次数与到期日 */}
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-slate-500">
                              <span className="truncate font-medium text-slate-700">
                                {item.customer}
                              </span>
                              <span className="text-slate-300">·</span>
                              <VendorLogo brand={item.brand} size="xs" showName />
                              <span className="text-slate-300">·</span>
                              <span className="tabular-nums text-slate-400">
                                第 {item.renewCount} 次续签
                              </span>
                              <span className="tabular-nums text-slate-400">
                                到期 {item.expiryDate}
                              </span>
                            </div>

                            {/* 第三行：扁平内联单号、设备 SN 与原合同追溯（杜绝嵌套灰框） */}
                            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                              <button
                                type="button"
                                onClick={(e) => copyInlineCode(e, item.code, '单号')}
                                title={`点击复制单号 ${item.code}`}
                                className="font-mono text-slate-500 transition-colors hover:text-[#2356D8]"
                              >
                                {item.code}
                              </button>
                              {item.snCode && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <button
                                    type="button"
                                    onClick={(e) => copyInlineCode(e, item.snCode, '设备 SN')}
                                    title={`点击复制 SN ${item.snCode}`}
                                    className="font-mono text-slate-500 transition-colors hover:text-[#2356D8]"
                                  >
                                    SN {item.snCode}
                                  </button>
                                </>
                              )}
                              {item.originalContractCode && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <button
                                    type="button"
                                    onClick={(e) =>
                                      copyInlineCode(e, item.originalContractCode, '原合同号')
                                    }
                                    title={`点击复制原合同号 ${item.originalContractCode}`}
                                    className="font-mono text-slate-500 transition-colors hover:text-[#2356D8]"
                                  >
                                    原合同 {item.originalContractCode}
                                  </button>
                                </>
                              )}
                              {item.matchedAsset && (
                                <>
                                  <span className="text-slate-300">·</span>
                                  <span className="truncate text-slate-400">
                                    {item.matchedAsset.spec} ×{item.matchedAsset.qty}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          {/* 右侧：金额 + 同比 + 负责人 + 核验进度 + 轻量悬停动作 */}
                          <div className="flex shrink-0 flex-col items-end gap-2">
                            <div className="text-right">
                              <div
                                className={`leading-none tabular-nums ${
                                  item.amountMasked
                                    ? 'text-[12.5px] font-medium text-slate-400'
                                    : 'text-[15px] font-bold text-[#2356D8]'
                                }`}
                              >
                                {item.amountMasked
                                  ? '权限脱敏'
                                  : `¥${(item.amount / 10000).toFixed(1)}万`}
                              </div>
                              <div className="mt-1 flex items-center justify-end gap-1 text-[10.5px] tabular-nums text-slate-400">
                                <span>
                                  {item.amountMasked
                                    ? '金额受控'
                                    : item.lastYearPremium ? `去年 ¥${(item.lastYearPremium / 10000).toFixed(1)}万` : null}
                                </span>
                                {!item.amountMasked && item.retentionDeltaPct !== null && (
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
                              className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => openRenewChangeWorkflow(item)}
                                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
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
                                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-500 transition hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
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
                          <span
                            className={`shrink-0 tabular-nums ${
                              item.amountMasked
                                ? 'font-medium text-slate-400'
                                : 'font-bold text-[#2356D8]'
                            }`}
                          >
                            {item.amountMasked ? '—' : `¥${(item.amount / 10000).toFixed(1)}万`}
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
      )}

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
                    const peers = board.items.filter((p) => !p.isWon && (activeItem.customerId
                      ? p.customerId === activeItem.customerId
                      : p.customer === activeItem.customer));
                    openRenewMergeWorkflow(peers.length > 1 ? peers : [activeItem]);
                  }}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  合并申请
                </button>
                {isFeatureEnabled('sales.priceApproval') && <button
                  type="button"
                  onClick={() => openPriceApprovalWorkflow(activeItem)}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  价格审批
                </button>}
                {!activeItem.isWon ? (
                  <button
                    type="button"
                    disabled={confirmingWin}
                    onClick={() => handleConfirmWin(activeItem)}
                    className="oa-btn-brand h-8 px-3 text-xs"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {confirmingWin ? '确认中...' : '确认续签'}
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F8A5F]">
                    <CheckCircle2 className="h-4 w-4" />
                    {activeItem.renewalContractCode ? '已转续约合同' : '已续签'}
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
                    {API_MODE === 'remote' && !activeItem.isWon && !activeItem.amountMasked ? (
                      <div>
                        <label htmlFor="renewal-amount" className="text-[11px] font-medium text-slate-500">续费金额（元）</label>
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            id="renewal-amount"
                            inputMode="decimal"
                            className="oa-input h-8 w-36 text-right font-semibold tabular-nums"
                            value={amountDraft ?? (activeItem.amount ? String(activeItem.amount) : '')}
                            placeholder="待定价"
                            disabled={savingAmount || confirmingWin}
                            onChange={(e) => setAmountDraft(e.target.value)}
                          />
                          {amountDraft !== null && (
                            <button type="button" className="oa-btn-ghost h-8 px-2 text-xs"
                              disabled={savingAmount} onClick={() => void saveAmount(activeItem)}>
                              {savingAmount ? '保存中…' : '保存金额'}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="text-[11px] font-medium text-slate-500">续费金额</div>
                        <div className="mt-0.5 text-lg font-bold tabular-nums text-[#2356D8]">
                          {activeItem.amountMasked ? '—' : `¥${activeItem.amount.toLocaleString('zh-CN')}`}
                        </div>
                      </>
                    )}
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] tabular-nums text-slate-500">
                      <span>
                        {activeItem.amountMasked
                          ? '当前账号无金额查看权限'
                          : activeItem.lastYearPremium ? `去年 ¥${activeItem.lastYearPremium.toLocaleString('zh-CN')}` : null}
                      </span>
                      {!activeItem.amountMasked && activeItem.retentionDeltaPct !== null && (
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
                  ...(activeItem.renewalContractCode ? [{
                    label: '续约合同号',
                    value: <CodeChip value={activeItem.renewalContractCode} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />,
                  }] : []),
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
                    disabled={savingNote}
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
                disabled={savingNote}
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
