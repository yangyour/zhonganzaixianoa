import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import {
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Cpu,
  FileDown,
  FileEdit,
  FileText,
  GitMerge,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Wrench,
  XCircle,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { CotermMergeModal } from '@/components/operation/CotermMergeModal';
import {
  downloadAnnualServiceReportPdf,
  markRenewalLost,
  type CotermMergeConfirmResult,
} from '@/services/api/portalRenewUpgrade.api';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SlaBadge } from '@/components/common/VisualBadges';
import { DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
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
import { useViewport } from '@/hooks/useViewport';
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

const LOST_REASON_PRESETS = [
  '预算削减',
  '客户更换品牌',
  '设备下线停用',
  '竞品低价中标',
  '客户主体变更',
] as const;

export const RenewProjectBoardPage: React.FC = () => {
  const { isMobile } = useViewport();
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
    create400Ticket,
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
  const [loadingBoard, setLoadingBoard] = useState(API_MODE === 'remote');
  const [forbiddenReason, setForbiddenReason] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [cachedActiveItem, setCachedActiveItem] = useState<RenewalItemView | null>(null);
  const [cotermTargets, setCotermTargets] = useState<RenewalItemView[]>([]);
  const [cotermOpen, setCotermOpen] = useState(false);
  const [lostTarget, setLostTarget] = useState<RenewalItemView | null>(null);
  const [lostReason, setLostReason] = useState<string>(LOST_REASON_PRESETS[0]);
  const [lostCompetitor, setLostCompetitor] = useState('');
  const [lostRemark, setLostRemark] = useState('');
  const [submittingLost, setSubmittingLost] = useState(false);
  const [lostIds, setLostIds] = useState<Record<string, string>>({});
  const [downloadingReportId, setDownloadingReportId] = useState<string | null>(null);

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
      setLoadingBoard(false);
      setForbiddenReason(null);
      return;
    }
    const controller = new AbortController();
    setLoadingBoard(true);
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
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingBoard(false);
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

  const selectedItems = useMemo(
    () => board.items.filter((i) => selectedIds.includes(i.id)),
    [board.items, selectedIds]
  );

  const selectedCustomerCount = useMemo(
    () => new Set(selectedItems.map((i) => i.customer)).size,
    [selectedItems]
  );

  const canCotermSelected = useMemo(() => {
    if (selectedItems.length < 2) return false;
    if (selectedItems.some((i) => i.isWon)) return false;
    return selectedCustomerCount === 1;
  }, [selectedItems, selectedCustomerCount]);

  const openCotermMerge = (targets: RenewalItemView[]) => {
    const valid = targets.filter((t) => !t.isWon);
    if (valid.length >= 2 && new Set(valid.map((t) => t.customer)).size === 1) {
      setCotermTargets(valid);
      setCotermOpen(true);
      return;
    }
    if (API_MODE === 'remote') {
      pushToast('请选择同一客户的至少两张待续费单', 'warning');
      return;
    }
    openRenewMergeWorkflow(targets);
  };

  const handleCotermMerged = (result: CotermMergeConfirmResult) => {
    if (API_MODE !== 'remote') {
      result.sourceRenewalIds.forEach((id) => {
        updateHubRow('renewProject', id, {
          status: '必签',
          progress: 100,
          extra: `已拉齐合并至合同 ${result.generatedContractCode}（到期 ${result.targetAlignDate}）`,
        });
      });
    } else {
      setRefreshNonce((n) => n + 1);
    }
    setSelectedIds([]);
    setActiveId(null);
    pushToast(
      `已拉齐合并 ${result.sourceRenewalIds.length} 项续费，生成续约合同 ${result.generatedContractCode}`,
      'success'
    );
  };

  const handleSubmitLost = async () => {
    if (!lostTarget || !lostReason.trim() || submittingLost) return;
    setSubmittingLost(true);
    try {
      const res = await markRenewalLost(lostTarget.id, {
        lostReason: lostReason.trim(),
        competitor: lostCompetitor.trim() || undefined,
        remark: lostRemark.trim() || undefined,
      });
      setLostIds((prev) => ({ ...prev, [lostTarget.id]: res.data.lostReason }));
      if (API_MODE !== 'remote') {
        updateHubRow('renewProject', lostTarget.id, {
          status: '参与',
          progress: 0,
          extra: `已弃续（${res.data.lostReason}）${lostRemark.trim() ? `：${lostRemark.trim()}` : ''}`,
        });
      } else {
        setRefreshNonce((n) => n + 1);
      }
      pushToast(`已归档弃续原因：${res.data.lostReason}`, 'info');
      setLostTarget(null);
      setLostCompetitor('');
      setLostRemark('');
      setActiveId(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '弃续归档失败，请重试', 'warning');
    } finally {
      setSubmittingLost(false);
    }
  };

  const handleDownloadAnnualReport = async (item: RenewalItemView) => {
    if (downloadingReportId) return;
    setDownloadingReportId(item.id);
    try {
      const res = await downloadAnnualServiceReportPdf(item.customerId || item.customer, {
        customerName: item.customer,
        salesOwner: item.owner,
        renewalAmountWan: item.amount / 10000,
      });
      pushToast(`已下载《${res.data.filename}》`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '报告下载失败，请重试', 'warning');
    } finally {
      setDownloadingReportId(null);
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

  const openRenewOpportunityWorkflow = (item: RenewalItemView) => {
    const tpl =
      WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_client_op') ||
      WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_renew') ||
      WORKFLOW_TEMPLATES[0];
    setActiveId(null);
    openStartWorkflow(tpl, {
      title: `${item.customer} ${item.brand} 续费扩容商机`,
      customerName: item.customer,
      amount: item.amount,
      remark: `源自续费单 ${item.code}${item.snCode ? ` · SN ${item.snCode}` : ''} · 到期 ${item.expiryDate}`,
    });
  };

  const handleQuickDispatchTicket = (item: RenewalItemView) => {
    if (API_MODE === 'remote') {
      const tpl = WORKFLOW_TEMPLATES.find((t) => t.code === 'wf_400') || WORKFLOW_TEMPLATES[0];
      openStartWorkflow(tpl, {
        title: `[${item.brand}] ${item.title} 续费前健康巡检`,
        customerName: item.customer,
        remark: `关联续费单 ${item.code}${item.snCode ? ` · SN ${item.snCode}` : ''}`,
      });
      return;
    }
    create400Ticket({
      customer: item.customer,
      title: `[${item.brand}] ${item.title} 续费前巡检`,
      snCode: item.snCode,
      owner: item.owner,
      ticketSource: '主动巡检',
      extra: `续费单 ${item.code} · 到期 ${item.expiryDate}`,
    });
  };

  const renderExpiryChip = (days: number, compact = false) => {
    if (days < 0) {
      return (
        <SlaBadge
          tone="overdue"
          label={compact ? '过保' : '已过保'}
          value={`${Math.abs(days)} 天`}
          compact
        />
      );
    }
    if (days <= 30) {
      return (
        <SlaBadge
          tone="soon"
          label="临期"
          value={`剩 ${days} 天`}
          compact
        />
      );
    }
    if (days <= 60) {
      return (
        <SlaBadge
          tone="normal"
          label="维保"
          value={`剩 ${days} 天`}
          compact
        />
      );
    }
    return (
      <span className="oa-gb oa-gb-silver !h-[21px] !px-2 !text-[10.5px] tabular-nums">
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
      {/* 顶部 4 栏续费核心经营指标带（手机/平板竖屏 2×2 紧凑矩阵） */}
      <MetricBand cols={4} className="[&>div>div]:grid-cols-2 lg:[&>div>div]:grid-cols-4">
        <MetricTile
          label="续费总额"
          value={
            forbiddenReason || amountMasked
              ? '—'
              : `¥${(board.metrics.totalAmount / 10000).toFixed(1)}`
          }
          unit={forbiddenReason || amountMasked ? undefined : '万'}
          subLabel={
            forbiddenReason
              ? '暂无查看权限'
              : amountMasked
              ? `金额已隐藏 · ${board.metrics.totalCount} 单`
              : `共 ${board.metrics.totalCount} 单`
          }
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="brand"
          highlight={!forbiddenReason && !amountMasked}
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="临期与过保预警"
          value={forbiddenReason ? '—' : board.metrics.urgentCount}
          unit={forbiddenReason ? undefined : '项'}
          subLabel={
            forbiddenReason
              ? '暂无查看权限'
              : `过保 ${board.metrics.expiredCount} · 30天内 ${board.metrics.within30Count}`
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
          highlight={!forbiddenReason && board.metrics.urgentCount > 0}
          active={!forbiddenReason && (expiryFilter === '已过保' || expiryFilter === '30天内')}
          onClick={
            forbiddenReason
              ? undefined
              : () =>
                  setExpiryFilter((cur) =>
                    cur === '已过保' ? '30天内' : cur === '30天内' ? '全部' : '已过保'
                  )
          }
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="续费金额留存率"
          value={forbiddenReason || amountMasked || !board.metrics.lastYearAmount ? '—' : `${board.metrics.retainRatePct}%`}
          subLabel={
            forbiddenReason
              ? '暂无查看权限'
              : amountMasked
              ? '金额已隐藏'
              : board.metrics.lastYearAmount ? `去年 ¥${(board.metrics.lastYearAmount / 10000).toFixed(1)}万` : '暂无上年对比'
          }
          icon={<TrendingUp className="h-3.5 w-3.5" />}
          tone="emerald"
          progress={
            forbiddenReason || amountMasked || !board.metrics.lastYearAmount
              ? undefined
              : Math.min(100, board.metrics.retainRatePct)
          }
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
        <MetricTile
          label="续签核验齐备"
          value={forbiddenReason ? '—' : `${board.metrics.verifiedCount}/${board.metrics.totalCount}`}
          unit={forbiddenReason ? undefined : '单'}
          subLabel={forbiddenReason ? '暂无查看权限' : `已续签 ${board.metrics.wonCount} 单`}
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone={forbiddenReason ? 'slate' : verifiedPct >= 80 ? 'emerald' : 'amber'}
          progress={forbiddenReason ? undefined : verifiedPct}
          className="min-w-0 !px-3 !py-2.5 sm:!px-4 sm:!py-3 lg:!px-5 lg:!py-3.5"
        />
      </MetricBand>

      {/* 手机双行 / 桌面单行筛选与操作工具条 */}
      <FilterToolbar>
        {/* 手机端黄金双行工具条（全宽到期窗无裁切 + 右缘渐隐提示） */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center gap-1.5">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜客户 / SN"
              widthClass="w-full"
              className="min-w-0 flex-1"
            />
            {board.brands.length > 1 && (
              <select
                aria-label="按原厂品牌筛选"
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                className="oa-input h-9 w-auto max-w-[82px] shrink-0 px-2 py-0.5 text-xs"
              >
                <option value="全部">原厂</option>
                {board.brands.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={scanning || Boolean(forbiddenReason)}
              onClick={handleScanExpiring}
              className="oa-btn-ghost h-9 shrink-0 px-2 text-xs disabled:opacity-45"
              title="扫描90天到期设备"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#0F8A5F] ${scanning ? 'animate-spin' : ''}`} />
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
              className="oa-btn-create h-9 shrink-0 px-3 text-xs disabled:opacity-45"
            >
              <span>+ 续费</span>
            </button>
          </div>

          <div className="relative flex items-center gap-1.5">
            <div className="-mx-1 flex-1 overflow-x-auto px-1 no-scrollbar">
              <FilterPillGroup
                layoutId="renew-expiry-pills-mobile"
                value={expiryFilter}
                onChange={(v) => setExpiryFilter(v as RenewalExpiryFilter)}
                className="!flex-nowrap w-max [&>button]:!px-2 [&>button]:!text-[11.5px]"
                options={[
                  { value: '全部', label: '全部', count: board.expiryCounts.all },
                  { value: '已过保', label: '过保', count: board.expiryCounts.expired },
                  { value: '30天内', label: '30天', count: board.expiryCounts.within30 },
                  { value: '60天内', label: '60天', count: board.expiryCounts.within60 },
                  { value: '90天内', label: '90天', count: board.expiryCounts.within90 },
                ]}
              />
            </div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="oa-btn-ghost relative z-10 h-[30px] shrink-0 px-2 text-xs"
                title="重置筛选"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <AnimatePresence>
            {selectedIds.length > 0 && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-3 py-1.5 text-xs">
                  <span className="truncate font-semibold text-[#1D46B8] tabular-nums">
                    已选 {selectedIds.length} 项
                    {!amountMasked &&
                      ` · ¥${(selectedItems.reduce((s, i) => s + i.amount, 0) / 10000).toFixed(1)}万`}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedIds([])}
                      className="rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-white/70 active:scale-[0.97]"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => openCotermMerge(selectedItems)}
                      className="inline-flex h-7 items-center gap-1 rounded-md bg-[#2356D8] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#1B44B0] active:scale-[0.97]"
                    >
                      <GitMerge className="h-3 w-3" />
                      {canCotermSelected ? '拉齐合并' : '合并申请'}
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 平板与桌面单行工具条 */}
        <div className="hidden flex-wrap items-center justify-between gap-2 md:flex">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <FilterPillGroup
              layoutId="renew-expiry-pills"
              value={expiryFilter}
              onChange={(v) => setExpiryFilter(v as RenewalExpiryFilter)}
              options={[
                { value: '全部', label: '全部', count: board.expiryCounts.all },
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
                className="oa-btn-ghost h-[30px] px-2 text-xs active:scale-[0.98]"
                title="重置筛选"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex w-full items-center gap-1.5 xl:w-auto xl:flex-nowrap">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜客户 / 续费号 / SN"
              widthClass="w-full xl:w-44 2xl:w-52"
              className="min-w-0 flex-1 xl:flex-none"
            />
            <button
              type="button"
              disabled={Boolean(forbiddenReason)}
              onClick={() => openCotermMerge(selectedItems)}
              className={`h-8 shrink-0 text-xs transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 ${
                canCotermSelected
                  ? 'inline-flex items-center gap-1.5 rounded-lg bg-[#2356D8] px-3 font-semibold text-white shadow-sm hover:bg-[#1B44B0]'
                  : selectedIds.length > 0
                  ? 'inline-flex items-center gap-1.5 rounded-lg border border-[#93B4FD] bg-[#EEF3FF] px-2.5 font-semibold text-[#1D46B8] hover:bg-[#E0E9FF]'
                  : 'oa-btn-ghost px-2.5'
              }`}
            >
              <GitMerge className={`h-3.5 w-3.5 ${canCotermSelected ? 'text-white' : 'text-[#2356D8]'}`} />
              <span>
                {canCotermSelected
                  ? `拉齐合并 (${selectedIds.length})`
                  : `合并续费${selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}`}
              </span>
            </button>
            <button
              type="button"
              disabled={scanning || Boolean(forbiddenReason)}
              onClick={handleScanExpiring}
              className="oa-btn-ghost h-8 shrink-0 px-2.5 text-xs active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              title="扫描 90 天内到期在保设备"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-[#0F8A5F] ${scanning ? 'animate-spin' : ''}`} />
              <span>扫描到期</span>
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
              className="oa-btn-brand h-8 shrink-0 px-3 text-xs active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <DuoPlusStarIcon className="h-3 w-3" />
              <span>发起续费</span>
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 必签 / 可控 / 参与 三端自适应工作台 */}
      {loadingBoard && !remoteBoard ? (
        <div className="grid grid-cols-1 gap-3.5 px-3.5 pb-6 pt-3.5 sm:px-4 lg:px-6 xl:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((colIdx) => (
            <div
              key={`renew-sk-${colIdx}`}
              className="overflow-hidden rounded-xl border border-[#DCE4F0] bg-white"
            >
              <div className="border-b border-[#EDF2F7] bg-[#FAFBFD] px-4 py-3">
                <div className="h-4 w-28 animate-pulse rounded bg-slate-200/80" />
                <div className="mt-2 h-3 w-36 animate-pulse rounded bg-slate-100" />
              </div>
              <div className="divide-y divide-[#EDF2F7] px-4">
                {[0, 1, 2].map((rowIdx) => (
                  <div key={rowIdx} className="space-y-2 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="h-4 w-3/5 animate-pulse rounded bg-slate-200/75" />
                      <div className="h-5 w-14 animate-pulse rounded-full bg-slate-100" />
                    </div>
                    <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
                    <div className="h-3 w-2/3 animate-pulse rounded bg-slate-100/80" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : forbiddenReason ? (
        <DataTableCard>
          <EmptyState
            icon={<Lock className="h-5 w-5 text-slate-400" />}
            title="暂无续费看板访问权限"
            description={forbiddenReason}
          />
        </DataTableCard>
      ) : (
        <>
          {/* 手机端（<768px）：三档带条数与待续费总额的 SegmentedTabs + 单栏聚焦流 */}
          <div className="space-y-3 px-3.5 pb-6 pt-3 md:hidden">
            <div
              role="tablist"
              aria-label="续费池切换"
              className="grid grid-cols-3 gap-1 rounded-xl border border-[#D8E1EE] bg-[#EDF2F7]/85 p-1"
            >
              {RENEW_COLUMNS.map((col) => {
                const poolGroup = board.pools[col.key];
                const active = expandedCol === col.key;
                return (
                  <button
                    key={col.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setExpandedCol(col.key)}
                    className={`relative min-h-[54px] rounded-[9px] px-2 py-1.5 text-left transition ${
                      active ? 'text-slate-900' : 'text-slate-500'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="renew-mobile-pool-tab"
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                        className="absolute inset-0 rounded-[9px] border border-[#D4DFEE] bg-white shadow-[0_2px_6px_rgba(15,23,42,0.08)]"
                      />
                    )}
                    <div className="relative z-10">
                      <div className="flex items-center justify-between gap-1">
                        <span className="inline-flex items-center gap-1 text-[12px] font-bold">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${col.dot}`} />
                          <span>{col.key}</span>
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-[1px] text-[10px] font-bold leading-tight tabular-nums ${
                            active
                              ? col.badgeCls
                              : 'bg-slate-200/75 text-slate-600'
                          }`}
                        >
                          {poolGroup.count}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-[11.5px] font-bold tabular-nums text-slate-900">
                        {amountMasked ? '已隐藏' : `¥${(poolGroup.amount / 10000).toFixed(1)}万`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              {(() => {
                const col = RENEW_COLUMNS.find((c) => c.key === expandedCol) || RENEW_COLUMNS[0];
                const poolGroup = board.pools[col.key];
                return (
                  <motion.section
                    key={`mobile-pool-${col.key}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className={`overflow-hidden rounded-xl border border-[#DCE4F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${col.topAccent}`}
                  >
                    <div className={`flex items-center justify-between gap-2 border-b border-[#EDF2F7] px-3.5 py-2.5 ${col.headerBg}`}>
                      <div className="flex items-center gap-2 text-xs">
                        <span className={`h-2 w-2 rounded-full ${col.dot}`} />
                        <span className={`font-bold ${col.accentText}`}>{col.label}</span>
                        <span className="text-[11px] tabular-nums text-slate-500">
                          {poolGroup.count} 单
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] tabular-nums">
                        {!amountMasked && (
                          <span className="font-bold text-slate-900">
                            ¥{(poolGroup.amount / 10000).toFixed(1)}万
                          </span>
                        )}
                        {poolGroup.urgentCount > 0 && (
                          <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-[#DC2626]">
                            临期 {poolGroup.urgentCount}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="divide-y divide-[#EDF2F7]">
                      {poolGroup.items.length === 0 ? (
                        <div className="px-4 py-10 text-center text-xs text-slate-400">
                          当前筛选下暂无{col.key}续费项目
                        </div>
                      ) : (
                        poolGroup.items.map((item) => {
                          const checked = selectedIds.includes(item.id);
                          return (
                            <div
                              key={item.id}
                              onClick={() => setActiveId(item.id)}
                              className={`px-3.5 py-3 text-xs transition-colors active:bg-[#F5F8FF] ${
                                checked ? 'bg-[#EEF3FF]/40' : 'bg-white'
                              }`}
                            >
                              {/* 顶行：勾选 + 标题 + 到期倒计时 */}
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 flex-1 items-start gap-2">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    aria-label={`勾选 ${item.title}`}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={() => toggleSelect(item.id)}
                                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#CBD5E1] accent-[#2356D8]"
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-slate-900">
                                      {item.title}
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                      <span className="truncate font-medium text-slate-700">
                                        {item.customer}
                                      </span>
                                      <VendorLogo brand={item.brand} size="xs" variant="pill" />
                                      {item.isWon && (
                                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0F8A5F]">
                                          <CheckCircle2 className="h-2.5 w-2.5" />
                                          已续签
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="shrink-0">
                                  {renderExpiryChip(item.daysToExpiry, true)}
                                </div>
                              </div>

                              {/* 中区：扁平三格核心数据微条（无嵌套灰框，极细分割线建立层级） */}
                              <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2 tabular-nums">
                                <div className="min-w-0">
                                  <div className="text-[10px] text-slate-400">待续金额</div>
                                  <div className="mt-0.5 truncate text-[13px] font-bold text-[#2356D8]">
                                    {item.amountMasked ? '已隐藏' : `¥${(item.amount / 10000).toFixed(1)}万`}
                                  </div>
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[10px] text-slate-400">到期 / 轮次</div>
                                  <div className="mt-0.5 truncate text-[11.5px] font-semibold text-slate-800">
                                    {item.expiryDate.slice(5)} · 第{item.renewCount}次
                                  </div>
                                </div>
                                <div className="min-w-0 text-right">
                                  <div className="text-[10px] text-slate-400">核验进度</div>
                                  <div
                                    className={`mt-0.5 text-[11.5px] font-semibold ${
                                      item.checksDone === 2 ? 'text-[#0F8A5F]' : 'text-[#B45309]'
                                    }`}
                                  >
                                    {item.checksDone}/2 · {item.progress}%
                                  </div>
                                </div>
                              </div>

                              {/* 单号与 SN 追溯行（无孤立前导点） */}
                              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-slate-400">
                                <span>{item.code}</span>
                                {item.snCode && <span>SN {item.snCode}</span>}
                                {item.originalContractCode && (
                                  <span className="truncate">原合同 {item.originalContractCode}</span>
                                )}
                              </div>

                              {/* 底行：责任人 + 快速转商机 / 派单动作 */}
                              <div
                                className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <AvatarChip name={item.owner} showName size="sm" />
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openRenewOpportunityWorkflow(item)}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#D8E1EE] bg-white px-2.5 text-[11px] font-semibold text-slate-700 active:bg-[#EEF3FF]"
                                  >
                                    <Send className="h-3 w-3 text-[#2356D8]" />
                                    转商机
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleQuickDispatchTicket(item)}
                                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] active:bg-[#E0E9FF]"
                                  >
                                    <Wrench className="h-3 w-3" />
                                    派巡检
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </motion.section>
                );
              })()}
            </AnimatePresence>
          </div>

          {/* 平板竖屏 & 横屏（768px–1279px）：2 栏首屏全景（必签 + 可控并排，参与跟进池铺底完整展现，零遗漏、零重复顶栏） */}
          <div className="hidden grid-cols-2 items-start gap-3.5 px-4 pb-6 pt-3.5 md:grid xl:hidden">
            {RENEW_COLUMNS.map((col, colIdx) => {
              const poolGroup = board.pools[col.key];
              const isThirdPool = colIdx === 2;
              return (
                <section
                  key={col.key}
                  className={`flex flex-col overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${col.topAccent} ${
                    isThirdPool ? 'col-span-2' : ''
                  }`}
                >
                  <div className={`flex items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-2.5 ${col.headerBg}`}>
                    <div className="flex min-w-0 items-center gap-2">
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
                    <div className="flex shrink-0 items-center gap-2 text-[11.5px] tabular-nums text-slate-600">
                      <span className="font-bold text-slate-900">
                        {amountMasked ? '已隐藏' : `¥${(poolGroup.amount / 10000).toFixed(1)}万`}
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

                  <div
                    className={
                      isThirdPool && poolGroup.items.length > 1
                        ? 'grid grid-cols-2 divide-x divide-[#EDF2F7]'
                        : 'divide-y divide-[#EDF2F7]'
                    }
                  >
                    {poolGroup.items.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-slate-400">
                        当前筛选下暂无{col.key}续费项目
                      </div>
                    ) : (
                      poolGroup.items.map((item) => {
                        const checked = selectedIds.includes(item.id);
                        return (
                          <div
                            key={item.id}
                            onClick={() => setActiveId(item.id)}
                            className={`cursor-pointer px-3.5 py-3 text-xs transition-colors hover:bg-[#F8FAFC] ${
                              checked ? 'bg-[#EEF3FF]/45' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-1 items-start gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  aria-label={`勾选 ${item.title}`}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={() => toggleSelect(item.id)}
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-[#CBD5E1] accent-[#2356D8]"
                                />
                                <span
                                  className="line-clamp-2 font-semibold leading-snug text-slate-900"
                                  title={item.title}
                                >
                                  {item.title}
                                </span>
                              </div>
                              <div className="shrink-0">
                                {renderExpiryChip(item.daysToExpiry, true)}
                              </div>
                            </div>

                            <div className="mt-1.5 flex items-center justify-between gap-2 pl-5.5 text-[11.5px]">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="truncate text-slate-600">{item.customer}</span>
                                <VendorLogo brand={item.brand} size="xs" />
                              </div>
                              <span className="shrink-0 font-bold tabular-nums text-[#2356D8]">
                                {item.amountMasked ? '已隐藏' : `¥${(item.amount / 10000).toFixed(1)}万`}
                              </span>
                            </div>

                            <div className="mt-2 flex items-center justify-between gap-2 pl-5.5 text-[11px] tabular-nums">
                              <div className="flex items-center gap-2">
                                <AvatarChip name={item.owner} showName size="sm" />
                                <span
                                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                    item.checksDone === 2
                                      ? 'bg-emerald-50 text-[#0F8A5F]'
                                      : 'bg-amber-50 text-[#B45309]'
                                  }`}
                                >
                                  核验 {item.checksDone}/2
                                </span>
                              </div>
                              <div
                                className="flex items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() => openRenewOpportunityWorkflow(item)}
                                  className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-[#EEF3FF] hover:text-[#1D46B8]"
                                >
                                  转商机
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleQuickDispatchTicket(item)}
                                  className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#1D46B8] hover:bg-[#EEF3FF]"
                                >
                                  派巡检
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>

          {/* 桌面端（>=1280px）：原有三栏同屏水平弹簧手风琴工作台（零退化） */}
          <div className="hidden xl:block">
            <LayoutGroup id="renew-pool-accordion">
            <div className="flex flex-col gap-3.5 px-4 pb-6 pt-3.5 lg:px-6 xl:flex-row xl:items-start">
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
                            {amountMasked ? '已隐藏' : `¥${(poolGroup.amount / 10000).toFixed(1)} 万`}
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
                                {/* 第一行：完整标题 + 到期预警 + 已转合同 */}
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span
                                    className="text-[13.5px] font-semibold leading-snug text-slate-900 group-hover:text-[#2356D8]"
                                    title={item.title}
                                  >
                                    {item.title}
                                  </span>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {renderExpiryChip(item.daysToExpiry)}
                                    {item.isWon && (
                                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F]">
                                        <CheckCircle2 className="h-3 w-3" />
                                        {item.renewalContractCode ? '已转续约合同' : '已续签'}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                {/* 第二行：客户 + 扁平原厂矢量标（统一两项，视觉节奏一致） */}
                                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-slate-500">
                                  <span className="truncate font-medium text-slate-700">
                                    {item.customer}
                                  </span>
                                  <VendorLogo brand={item.brand} size="xs" showName />
                                </div>

                                {/* 第三行：续签轮次、到期日与扁平内联单号/SN/原合同追溯 */}
                                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 tabular-nums">
                                  <span className="text-slate-400">第 {item.renewCount} 次续签</span>
                                  <span className="text-slate-400">到期 {item.expiryDate}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => copyInlineCode(e, item.code, '单号')}
                                    title={`点击复制单号 ${item.code}`}
                                    className="font-mono text-slate-500 transition-colors hover:text-[#2356D8]"
                                  >
                                    {item.code}
                                  </button>
                                  {item.snCode && (
                                    <button
                                      type="button"
                                      onClick={(e) => copyInlineCode(e, item.snCode, '设备 SN')}
                                      title={`点击复制 SN ${item.snCode}`}
                                      className="font-mono text-slate-500 transition-colors hover:text-[#2356D8]"
                                    >
                                      SN {item.snCode}
                                    </button>
                                  )}
                                  {item.originalContractCode && (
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
                                  )}
                                  {item.matchedAsset && (
                                    <span className="truncate text-slate-400">
                                      {item.matchedAsset.spec} ×{item.matchedAsset.qty}
                                    </span>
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
                                      ? '已隐藏'
                                      : `¥${(item.amount / 10000).toFixed(1)}万`}
                                  </div>
                                  <div className="mt-1 flex items-center justify-end gap-1 text-[10.5px] tabular-nums text-slate-400">
                                    <span>
                                      {item.amountMasked
                                        ? '无金额权限'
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
                                  className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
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
                                      openCotermMerge(peers.length > 1 ? peers : [item]);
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
                            <div className="flex items-center justify-between gap-2.5">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <VendorLogo brand={item.brand} size="xs" />
                                <span className="truncate font-semibold text-slate-900" title={item.title}>
                                  {item.title}
                                </span>
                              </div>
                              <div className="shrink-0">
                                {renderExpiryChip(item.daysToExpiry, true)}
                              </div>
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
          </div>
        </>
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
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
        footer={
          activeItem ? (
            <div className="flex w-full items-center justify-between gap-2">
              <div className="hidden items-center gap-1 sm:flex">
                {(['必签', '可控', '参与'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    disabled={activeItem.isWon}
                    onClick={() => handleMovePool(activeItem, tier)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${
                      activeItem.pool === tier
                        ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                        : 'border-[#E2E8F0] bg-white text-slate-600 hover:bg-[#F7F9FC]'
                    }`}
                  >
                    {tier}
                  </button>
                ))}
              </div>

              <div className="flex w-full items-center gap-1.5 sm:w-auto sm:flex-wrap">
                <button
                  type="button"
                  onClick={() => openRenewChangeWorkflow(activeItem)}
                  className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs active:scale-[0.98] sm:h-8"
                >
                  <FileEdit className="h-3.5 w-3.5" />
                  变更
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const peers = board.items.filter((p) => !p.isWon && (activeItem.customerId
                      ? p.customerId === activeItem.customerId
                      : p.customer === activeItem.customer));
                    openCotermMerge(peers.length > 1 ? peers : [activeItem]);
                  }}
                  className="oa-btn-ghost h-9 shrink-0 px-2.5 text-xs active:scale-[0.98] sm:h-8"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  拉齐合并
                </button>
                <button
                  type="button"
                  disabled={downloadingReportId === activeItem.id}
                  onClick={() => void handleDownloadAnnualReport(activeItem)}
                  className="oa-btn-ghost hidden h-8 shrink-0 px-2.5 text-xs active:scale-[0.98] sm:inline-flex"
                >
                  {downloadingReportId === activeItem.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" />
                  ) : (
                    <FileDown className="h-3.5 w-3.5 text-[#2356D8]" />
                  )}
                  {downloadingReportId === activeItem.id ? '生成中...' : '年度报告'}
                </button>
                {!activeItem.isWon && (
                  <button
                    type="button"
                    onClick={() => {
                      setLostReason(LOST_REASON_PRESETS[0]);
                      setLostCompetitor('');
                      setLostRemark('');
                      setLostTarget(activeItem);
                    }}
                    className="oa-btn-ghost h-9 shrink-0 px-2 text-xs text-[#DC2626] hover:bg-rose-50 sm:h-8"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    弃续
                  </button>
                )}
                {isFeatureEnabled('sales.priceApproval') && <button
                  type="button"
                  onClick={() => openPriceApprovalWorkflow(activeItem)}
                  className="oa-btn-ghost hidden h-8 px-2.5 text-xs sm:inline-flex"
                >
                  价格审批
                </button>}
                {!activeItem.isWon ? (
                  <button
                    type="button"
                    disabled={confirmingWin}
                    onClick={() => handleConfirmWin(activeItem)}
                    className={`inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-[9px] bg-[#2356D8] px-3.5 text-xs font-semibold text-white transition hover:bg-[#1B44B0] disabled:opacity-50 sm:h-8 ${isMobile ? 'min-w-0 flex-1' : ''}`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {confirmingWin ? '确认中...' : '确认续签'}
                  </button>
                ) : (
                  <span className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#0F8A5F]">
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
            {/* 续费金额、续费池切换（手机内置于顶区防底栏拥挤）与推进进度 */}
            <DrawerSection>
              <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  <RingGauge
                    value={activeItem.progress}
                    size={64}
                    strokeWidth={6}
                    color={activeItem.isWon ? '#0F8A5F' : '#2356D8'}
                    subLabel="进度"
                  />
                  <div className="min-w-0">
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
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void saveAmount(activeItem);
                              } else if (e.key === 'Escape') {
                                e.stopPropagation();
                                setAmountDraft(null);
                              }
                            }}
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
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums text-slate-500">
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

              {/* 手机端续费池内联切换 */}
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-3 sm:hidden">
                <span className="shrink-0 text-[11px] font-medium text-slate-500">所属续费池</span>
                <div className="grid flex-1 max-w-[220px] grid-cols-3 gap-1 rounded-lg bg-[#F1F5F9] p-0.5">
                  {(['必签', '可控', '参与'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      disabled={activeItem.isWon}
                      onClick={() => handleMovePool(activeItem, tier)}
                      className={`h-7 rounded-md text-[11.5px] font-semibold transition disabled:opacity-45 ${
                        activeItem.pool === tier
                          ? 'bg-white text-[#1D46B8] shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {tier}
                    </button>
                  ))}
                </div>
              </div>
              {lostIds[activeItem.id] && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-[#DC2626]">
                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>已归档弃续原因：{lostIds[activeItem.id]}</span>
                </div>
              )}
            </DrawerSection>

            {/* 设备 SN 与原合同追溯（单层白卡极细分割线布局，零卡片套卡片、零 375px 溢出） */}
            <DrawerSection
              title="设备 SN 与原合同追溯"
              icon={<Cpu className="h-3.5 w-3.5" />}
              tone="brand"
            >
              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                {activeItem.renewalContractCode && (
                  <div className="col-span-2 min-w-0 border-b border-[#EDF2F7] pb-2.5">
                    <div className="text-[11px] text-slate-400">续约合同号</div>
                    <button
                      type="button"
                      onClick={(e) => copyInlineCode(e, activeItem.renewalContractCode!, '续约合同号')}
                      className="mt-0.5 break-all text-left font-mono text-xs font-semibold text-[#0F8A5F] hover:underline"
                    >
                      {activeItem.renewalContractCode}
                    </button>
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">续费单号</div>
                  <button
                    type="button"
                    onClick={(e) => copyInlineCode(e, activeItem.code, '续费单号')}
                    className="mt-0.5 max-w-full truncate font-mono text-xs font-semibold text-slate-900 hover:text-[#2356D8]"
                  >
                    {activeItem.code}
                  </button>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">原销售合同号</div>
                  {activeItem.originalContractCode ? (
                    <button
                      type="button"
                      onClick={(e) => copyInlineCode(e, activeItem.originalContractCode, '原合同号')}
                      className="mt-0.5 max-w-full truncate font-mono text-xs font-semibold text-slate-900 hover:text-[#2356D8]"
                    >
                      {activeItem.originalContractCode}
                    </button>
                  ) : (
                    <div className="mt-0.5 text-slate-400">待关联合同</div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">在保设备 SN</div>
                  {activeItem.snCode ? (
                    <button
                      type="button"
                      onClick={(e) => copyInlineCode(e, activeItem.snCode, '设备 SN')}
                      className="mt-0.5 max-w-full truncate font-mono text-xs font-semibold text-slate-900 hover:text-[#2356D8]"
                    >
                      {activeItem.snCode}
                    </button>
                  ) : (
                    <div className="mt-0.5 text-slate-400">待关联 SN</div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400">维保到期日</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-semibold tabular-nums text-slate-900">
                    <span>{activeItem.expiryDate}</span>
                    {renderExpiryChip(activeItem.daysToExpiry, true)}
                  </div>
                </div>
              </div>

              <div className="mt-3 divide-y divide-[#EDF2F7] border-t border-[#EDF2F7] pt-2.5">
                <div className="flex items-start justify-between gap-3 py-2 first:pt-0">
                  <span className="shrink-0 text-[11px] text-slate-400">原合同名称</span>
                  <span className="min-w-0 text-right font-medium text-slate-800">
                    {activeItem.originalContractName || '历史存量维保合同'}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3 py-2">
                  <span className="shrink-0 text-[11px] text-slate-400">设备规格</span>
                  <span className="min-w-0 text-right font-medium tabular-nums text-slate-800">
                    {activeItem.matchedAsset
                      ? `${activeItem.matchedAsset.productName}（${activeItem.matchedAsset.spec} ×${activeItem.matchedAsset.qty}）`
                      : `${activeItem.brand} 在保维保包`}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 py-2">
                  <span className="shrink-0 text-[11px] text-slate-400">原维保周期</span>
                  <span className="min-w-0 text-right tabular-nums text-slate-600">
                    {activeItem.matchedAsset
                      ? `${activeItem.matchedAsset.serviceStart} 至 ${activeItem.matchedAsset.serviceEnd}`
                      : `到期日 ${activeItem.expiryDate}`}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 pt-2">
                  <span className="shrink-0 text-[11px] text-slate-400">负责人 / 轮次</span>
                  <span className="inline-flex items-center gap-2">
                    <AvatarChip name={activeItem.owner} showName size="sm" />
                    <span className="tabular-nums text-slate-400">第 {activeItem.renewCount} 次</span>
                  </span>
                </div>
              </div>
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
                          disabled={activeItem.isWon}
                          checked={checked}
                          onChange={() => handleToggleCheck(activeItem, idx)}
                          className="h-4 w-4 accent-[#0F8A5F] disabled:opacity-50"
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
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5 sm:hidden">
                <button
                  type="button"
                  disabled={downloadingReportId === activeItem.id}
                  onClick={() => void handleDownloadAnnualReport(activeItem)}
                  className="oa-btn-ghost h-8 px-2.5 text-xs"
                >
                  <FileDown className="h-3.5 w-3.5 text-[#2356D8]" />
                  {downloadingReportId === activeItem.id ? '生成中...' : '下载年度服务报告 PDF'}
                </button>
                {lostIds[activeItem.id] && (
                  <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-[#DC2626]">
                    已弃续 · {lostIds[activeItem.id]}
                  </span>
                )}
              </div>
            </DrawerSection>
          </div>
        )}
      </Drawer>

      {/* 勾选多张续费单时的底部浮动拉齐合并条 */}
      <AnimatePresence>
        {selectedItems.length >= 2 && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="fixed bottom-5 left-1/2 z-40 hidden -translate-x-1/2 items-center gap-3 rounded-2xl border border-[#93B4FD] bg-white/95 px-4 py-2.5 text-xs shadow-[0_12px_32px_rgba(15,23,42,0.14)] backdrop-blur-md md:flex"
          >
            <span className="max-w-[180px] truncate font-semibold text-slate-800">
              {canCotermSelected
                ? selectedItems[0]?.customer
                : `跨 ${selectedCustomerCount} 家客户`}
            </span>
            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 font-semibold text-[#1D46B8] tabular-nums">
              已选 {selectedItems.length} 项
            </span>
            {!amountMasked && (
              <span className="text-slate-500 tabular-nums">
                年费合计 ¥{(selectedItems.reduce((s, i) => s + i.amount, 0) / 10000).toFixed(1)}万
              </span>
            )}
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-lg px-2 py-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 active:scale-[0.97]"
            >
              清空
            </button>
            <button
              type="button"
              onClick={() => openCotermMerge(selectedItems)}
              className="oa-btn-brand h-8 px-3 text-xs active:scale-[0.98]"
            >
              <GitMerge className="h-3.5 w-3.5" />
              {canCotermSelected ? '拉齐合并续签' : '发起合并申请'}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Co-terming 拉齐合并折算弹窗 */}
      <CotermMergeModal
        open={cotermOpen}
        items={cotermTargets}
        onClose={() => setCotermOpen(false)}
        onMerged={handleCotermMerged}
      />

      {/* 弃续原因归档弹窗 */}
      <Modal
        open={Boolean(lostTarget)}
        onClose={() => setLostTarget(null)}
        title="弃续原因归档"
        subtitle={lostTarget ? `${lostTarget.code} · ${lostTarget.customer}` : ''}
        icon={<XCircle className="h-4 w-4" />}
        tone="rose"
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setLostTarget(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submittingLost || !lostReason.trim()}
              onClick={handleSubmitLost}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#DC2626] px-3 text-xs font-semibold text-white transition hover:bg-[#B91C1C] disabled:opacity-50"
            >
              {submittingLost ? '归档中...' : '确认弃续归档'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <div className="mb-1.5 font-medium text-slate-700">主要弃续原因 *</div>
            <div className="flex flex-wrap gap-1.5">
              {LOST_REASON_PRESETS.map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setLostReason(reason)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                    lostReason === reason
                      ? 'bg-rose-50 font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-300'
                      : 'bg-[#F3F6FA] text-slate-600 hover:bg-[#E7ECF4]'
                  }`}
                >
                  {reason}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">替代厂商 / 竞品（选填）</label>
            <input
              value={lostCompetitor}
              onChange={(e) => setLostCompetitor(e.target.value)}
              placeholder="如：更换其他品牌防火墙或自研替代"
              className="oa-input w-full text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">复盘备注（选填）</label>
            <textarea
              rows={2}
              value={lostRemark}
              onChange={(e) => setLostRemark(e.target.value)}
              placeholder="补充客户反馈、价格差距或后续二次激活时机"
              className="oa-input w-full resize-none text-xs"
            />
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
