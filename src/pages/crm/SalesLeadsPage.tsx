import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  MessageSquare,
  Package,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { DuoPlusStarIcon } from '@/components/common/ArtisanIcons';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { Modal } from '@/components/common/Modal';
import { DEFAULT_VENDOR_BRANDS, MoneyInput, VendorSelect } from '@/components/ui/OverlayFormKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  SearchPillInput,
  SegmentedTabs,
  TableSkeletonRows,
} from '@/components/ui/StripeKit';
import {
  CodeChip,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import { API_MODE, request } from '@/services/http';
import {
  addLeadComment as addLeadCommentApi,
  calculateEquipmentTotal,
  claimLead as claimLeadApi,
  convertLeadToProject as convertLeadToProjectApi,
  createLead as createLeadApi,
  formatIsoDateOnly,
  listLeads as listLeadsApi,
  safeRate,
  type NormalizedLeadItem,
} from '@/services/api/salesProject.api';
import { useOAStore } from '@/store/OAStoreContext';
import { checkLeadCollision } from '@/services/api/salesUpgrade.api';
import { getTodayStr } from '@/utils/date';
import type { EquipmentLineItem, LeadItem, ProjectRecord } from '@/types/oa';

const CONVERT_BRANDS = ['华为', '深信服', 'IP-guard', '文亭', '长亭', '天融信', '安恒', '华三'] as const;

interface SelectOption {
  value: string;
  label: string;
}

/**
 * 商务蓝铂自定义下拉选择器（彻底替代原生黑箭头 <select>）
 */
const BluePlatinumSelect: React.FC<{
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel: string;
  placeholder?: string;
  compact?: boolean;
  className?: string;
}> = ({ value, onChange, options, ariaLabel, placeholder = '请选择', compact = true, className = '' }) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      const root = wrapRef.current;
      (root?.querySelector<HTMLElement>('[aria-selected="true"]') ?? root?.querySelector<HTMLElement>('[role="option"]'))?.focus();
    }
  }, [open]);

  const selected = options.find((opt) => opt.value === value);

  return (
    <div
      ref={wrapRef}
      className={`relative min-w-0 ${className}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        const trigger = e.currentTarget.querySelector('button');
        if (open && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          trigger?.focus();
          return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        if (!open) return setOpen(true);
        const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'));
        if (!items.length) return;
        const index = items.findIndex((el) => el === e.target);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
          : (index + items.length + (e.key === 'ArrowDown' ? 1 : -1)) % items.length;
        items[next].focus();
      }}
    >
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center justify-between gap-2 rounded-[8px] border bg-white text-left transition ${
          compact ? 'h-8 min-w-[112px] px-2.5 text-xs' : 'h-9 w-full px-3 text-[13px]'
        } ${
          open
            ? 'border-[#2356D8] text-[#1D46B8] ring-2 ring-[#2356D8]/15'
            : value
            ? 'border-[#CBD5E1] text-slate-800 hover:border-[#94A3B8]'
            : 'border-[#CBD5E1] text-slate-600 hover:border-[#94A3B8]'
        }`}
      >
        <span className="truncate font-medium">{selected?.label ?? placeholder}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-150 ${
            open ? 'rotate-180 text-[#2356D8]' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="listbox"
            aria-label={ariaLabel}
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
            className="absolute left-0 top-full z-40 mt-1 max-h-60 min-w-full overflow-y-auto rounded-lg border border-[#DCE3EE] bg-white py-1 shadow-[0_10px_28px_rgba(15,23,42,0.12)]"
          >
            {options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={`${opt.value}-${opt.label}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  tabIndex={-1}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    wrapRef.current?.querySelector('button')?.focus();
                  }}
                  className={`flex w-full items-center justify-between gap-2 whitespace-nowrap px-3 py-1.5 text-left text-xs transition ${
                    active
                      ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8]'
                      : 'text-slate-700 hover:bg-[#F5F8FF] hover:text-slate-900'
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

function inferConvertPreset(lead: NormalizedLeadItem): {
  brand: string;
  productName: string;
  model: string;
  unitPrice: number;
  projectSuffix: string;
} {
  // 未确认预算时不把演示金额带入真实项目。
  const realAmount = lead.estimatedAmount || 0;
  const unitPrice = (example: number) => API_MODE === 'remote' ? realAmount : realAmount || example;
  const realBrand = lead.vendorBrand && isKnownVendor(lead.vendorBrand) ? lead.vendorBrand : '';
  const text = `${lead.customer} ${lead.title || ''} ${lead.vendorBrand || ''} ${lead.comments.join(' ')}`.toLowerCase();
  if (realBrand === 'IP-guard' || /加密|终端|防泄密|dlp|ip-?guard|ipg/.test(text)) {
    return {
      brand: realBrand || 'IP-guard',
      productName: lead.title || '终端安全与数据防泄密平台',
      model: 'IPG-V4-ENT',
      unitPrice: unitPrice(360000),
      projectSuffix: lead.title || '终端防泄密建设',
    };
  }
  if (realBrand === '深信服' || /sd-?wan|零信任|防火墙|隔离|超融合|灾备|深信服/.test(text)) {
    return {
      brand: realBrand || '深信服',
      productName: lead.title || '边界安全与零信任网关',
      model: 'AF-2000-FH',
      unitPrice: unitPrice(280000),
      projectSuffix: lead.title || '安全网关与组网建设',
    };
  }
  if (realBrand === '华为' || /交换机|100g|数据中心|全光|无线|准入|华为/.test(text)) {
    return {
      brand: realBrand || '华为',
      productName: lead.title || '数据中心核心交换机',
      model: 'CE16804-B',
      unitPrice: unitPrice(420000),
      projectSuffix: lead.title || '数据中心网络建设',
    };
  }
  return {
    brand: realBrand || '华为',
    productName: lead.title || '网络与安全集成设备',
    model: 'STD-2026',
    unitPrice: unitPrice(340000),
    projectSuffix: lead.title || '网络与安全建设',
  };
}

function parseCommentEntry(raw: string): { author?: string; date?: string; body: string } {
  const m = raw.match(/^([^（(：:]+)[（(](\d{4}-\d{2}-\d{2})[）)][:：]\s*(.+)$/);
  if (m) {
    return { author: m[1].trim(), date: m[2], body: m[3].trim() };
  }
  return { body: raw };
}

function getDefaultSignDate(): string {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth() + 2, 15);
  return getTodayStr(next);
}

export const SalesLeadsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    visibleLeads,
    visibleProjects,
    customers,
    methodologyConfig,
    addLead: addLeadInStore,
    claimLead: claimLeadInStore,
    commentLead: commentLeadInStore,
    convertLeadToProject: convertLeadInStore,
    pushToast,
  } = useOAStore();

  const currentUser = user?.name || '向望俊';
  const currentUserId = user?.id || '';
  const leadSources = methodologyConfig.options.customerSources;
  const riskOptions = methodologyConfig.options.riskTypes;
  const fallbackLeadsRef = useRef(visibleLeads);
  fallbackLeadsRef.current = visibleLeads;

  // Remote 模式拉取真实 DB 线索（mock 模式直接响应 OAStoreContext 实时状态）
  const [remoteLeads, setRemoteLeads] = useState<NormalizedLeadItem[] | null>(null);
  const [loadingLeads, setLoadingLeads] = useState(API_MODE === 'remote');
  const [leadLoadFailed, setLeadLoadFailed] = useState(false);
  const [mockReturnedIds, setMockReturnedIds] = useState<Record<string, boolean>>({});
  const leads: NormalizedLeadItem[] = useMemo(() => {
    if (API_MODE === 'remote') return remoteLeads ?? [];
    return (visibleLeads as NormalizedLeadItem[]).map((l) =>
      mockReturnedIds[l.id]
        ? { ...l, status: '待认领', owner: '-', salesOwner: '', isMine: false, claimedAt: '-' }
        : l
    );
  }, [remoteLeads, visibleLeads, mockReturnedIds]);

  const [tab, setTab] = useState<'pool' | 'mine'>('pool');
  const [mineStatusFilter, setMineStatusFilter] = useState<'全部' | '跟进中' | '跟进超期' | '已转项目'>('全部');
  const [keyword, setKeyword] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [sortState, setSortState] = useState<SortState | null>(null);

  // 防重入认领状态（同步 Ref + UI 禁用态双保险）
  const claimingRef = useRef<Set<string>>(new Set());
  const [claimingIds, setClaimingIds] = useState<Record<string, boolean>>({});

  // 退回公海确认弹窗状态
  const [returnTarget, setReturnTarget] = useState<NormalizedLeadItem | null>(null);
  const [returningLead, setReturningLead] = useState(false);

  // 新增线索弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [newCustomer, setNewCustomer] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newSource, setNewSource] = useState(leadSources[0] || '原厂生态协同');
  const [newBrand, setNewBrand] = useState<string>('华为');
  const [newEstimatedWan, setNewEstimatedWan] = useState('');
  const [newNote, setNewNote] = useState('');
  const [creatingLead, setCreatingLead] = useState(false);
  const [remoteCollisionMatches, setRemoteCollisionMatches] = useState<
    { id: string; type: string; companyName: string; ownerName: string; matchBy: string }[]
  >([]);
  const [checkingCollision, setCheckingCollision] = useState(false);
  const [collisionFailed, setCollisionFailed] = useState(false);

  useEffect(() => {
    const q = newCustomer.trim();
    setRemoteCollisionMatches([]);
    setCollisionFailed(false);
    if (!createOpen || API_MODE !== 'remote' || q.length < 2) {
      setRemoteCollisionMatches([]);
      setCheckingCollision(false);
      return;
    }
    setCheckingCollision(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void checkLeadCollision(q, '', controller.signal)
        .then((matches) => {
          if (!controller.signal.aborted) setRemoteCollisionMatches(Array.isArray(matches) ? matches : []);
        })
        .catch(() => {
          if (!controller.signal.aborted) setCollisionFailed(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setCheckingCollision(false);
        });
    }, 280);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [createOpen, newCustomer]);

  // 跟进评论弹窗
  const [commentTargetId, setCommentTargetId] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // 一键转正式立项弹窗（带入客户信息与预估产品设备清单）
  const [convertTarget, setConvertTarget] = useState<NormalizedLeadItem | null>(null);
  const [projName, setProjName] = useState('');
  const [projBrand, setProjBrand] = useState<string>('华为');
  const [projRiskType, setProjRiskType] = useState<ProjectRecord['riskType']>('无风险');
  const [projSignDate, setProjSignDate] = useState<string>(getDefaultSignDate);
  const [convertItems, setConvertItems] = useState<EquipmentLineItem[]>([]);
  const [manualFallbackAmount, setManualFallbackAmount] = useState('500000');
  const [converting, setConverting] = useState(false);

  const refreshRemoteLeads = useCallback(
    async (signal?: AbortSignal) => {
      if (API_MODE !== 'remote') return;
      setLoadingLeads(true);
      setLeadLoadFailed(false);
      try {
        const res = await listLeadsApi(
          { tab: 'all', currentUser, currentUserId },
          fallbackLeadsRef.current,
          signal
        );
        if (signal?.aborted) return;
        if (res.source === 'remote') {
          setRemoteLeads(res.data);
        } else {
          setLeadLoadFailed(true);
        }
      } catch {
        if (!signal?.aborted) setLeadLoadFailed(true);
      } finally {
        if (!signal?.aborted) setLoadingLeads(false);
      }
    },
    [currentUser, currentUserId]
  );

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    void refreshRemoteLeads(ctrl.signal);
    return () => ctrl.abort();
  }, [refreshRemoteLeads]);

  const isMyLead = useCallback(
    (l: NormalizedLeadItem) =>
      Boolean(
        l.isMine ||
          (l.owner && l.owner !== '-' && (l.owner === currentUser || l.salesOwner === currentUser))
      ),
    [currentUser]
  );

  const commentTarget = useMemo(
    () => leads.find((l) => l.id === commentTargetId) || null,
    [leads, commentTargetId]
  );

  const matchedConvertCustomer = useMemo(
    () => (convertTarget ? customers.find((c) => c.name === convertTarget.customer) || null : null),
    [convertTarget, customers]
  );

  const convertEstimatedAmount = useMemo(() => {
    if (convertItems.length > 0) {
      return calculateEquipmentTotal(convertItems);
    }
    const parsed = Number(manualFallbackAmount);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [convertItems, manualFallbackAmount]);

  const pendingCount = useMemo(
    () => leads.filter((l) => l.status === '待认领' && !l.isClosed).length,
    [leads]
  );
  const myLeads = useMemo(() => leads.filter(isMyLead), [leads, isMyLead]);
  const myFollowingCount = useMemo(
    () => myLeads.filter((l) => l.status === '跟进中' && !l.isClosed).length,
    [myLeads]
  );
  const myOverdueCount = useMemo(
    () => myLeads.filter((l) => l.status === '跟进中' && !l.isClosed && l.recycleOverdue).length,
    [myLeads]
  );
  const convertedCount = useMemo(
    () => leads.filter((l) => l.status === '已转项目' && !l.isClosed).length,
    [leads]
  );
  const convRate = useMemo(() => Math.round(safeRate(convertedCount, leads.length, 0)), [convertedCount, leads.length]);

  // 新增线索实时撞单检索（检索线索池 + 在跟项目 + 已有客户）
  const commentLog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (commentLog.current) commentLog.current.scrollTop = commentLog.current.scrollHeight;
  }, [commentTargetId, commentTarget?.comments.length]);

  const createCollisionMatches = useMemo(() => {
    const q = newCustomer.trim().toLowerCase();
    if (q.length < 2) return null;
    const matchedLeads = leads
      .filter((l) => !l.isClosed && l.customer.toLowerCase().includes(q))
      .slice(0, 3);
    const matchedProjects = visibleProjects
      .filter(
        (p) =>
          p.projectStatus !== '丢单' &&
          p.stageSwitchOpen !== false &&
          p.customerName.toLowerCase().includes(q)
      )
      .slice(0, 3);
    const matchedCustomers = customers
      .filter((c) => c.name.toLowerCase().includes(q))
      .slice(0, 2);
    return { matchedLeads, matchedProjects, matchedCustomers };
  }, [newCustomer, leads, visibleProjects, customers]);

  const convertCollisionProjects = useMemo(() => {
    if (!convertTarget) return [];
    const targetCus = convertTarget.customer.trim().toLowerCase();
    return visibleProjects
      .filter(
        (p) =>
          p.projectStatus !== '丢单' &&
          p.stageSwitchOpen !== false &&
          p.customerName.trim().toLowerCase() === targetCus
      )
      .slice(0, 3);
  }, [convertTarget, visibleProjects]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const base = leads.filter((l) => {
      if (tab === 'pool') {
        if (l.status !== '待认领' || l.isClosed) return false;
      } else {
        if (!isMyLead(l)) return false;
        if (mineStatusFilter === '跟进中' && (l.status !== '跟进中' || l.isClosed)) return false;
        if (mineStatusFilter === '跟进超期' && (l.status !== '跟进中' || l.isClosed || !l.recycleOverdue)) return false;
        if (mineStatusFilter === '已转项目' && (l.status !== '已转项目' || l.isClosed)) return false;
      }
      if (
        kw &&
        !l.customer.toLowerCase().includes(kw) &&
        !l.code.toLowerCase().includes(kw) &&
        !(l.title || '').toLowerCase().includes(kw) &&
        !(l.vendorBrand || '').toLowerCase().includes(kw) &&
        !l.comments.some((c) => c.toLowerCase().includes(kw))
      ) {
        return false;
      }
      if (sourceFilter && l.source !== sourceFilter) return false;
      return true;
    });

    if (!sortState) return base;
    const { key, dir } = sortState;
    return [...base].sort((a, b) =>
      dir === 'asc'
        ? String(a[key as keyof LeadItem] ?? '').localeCompare(String(b[key as keyof LeadItem] ?? ''), 'zh-CN')
        : String(b[key as keyof LeadItem] ?? '').localeCompare(String(a[key as keyof LeadItem] ?? ''), 'zh-CN')
    );
  }, [leads, tab, mineStatusFilter, keyword, sourceFilter, isMyLead, sortState]);

  const handleClaimLead = async (item: NormalizedLeadItem) => {
    if (claimingRef.current.has(item.id)) return;
    claimingRef.current.add(item.id);
    setClaimingIds((prev) => ({ ...prev, [item.id]: true }));

    try {
      const res = await claimLeadApi(item.id, {
        operator: currentUser,
        operatorId: currentUserId,
        currentLeads: leads,
      });

      if (res.duplicateInFlight) return;

      if (res.conflict) {
        pushToast(res.message, 'warning');
        if (API_MODE === 'remote') {
          await refreshRemoteLeads();
        }
        return;
      }

      if (!res.ok || res.source === 'fallback') {
        pushToast(res.message, 'warning');
        return;
      }
      if (res.source === 'remote') {
        setRemoteLeads((prev) =>
          prev?.map((l) => l.id === item.id ? { ...l, ...res.data, isMine: true } : l) ?? null
        );
        pushToast(res.message, 'success');
      } else {
        setMockReturnedIds((prev) => {
          if (!prev[item.id]) return prev;
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        claimLeadInStore(item.id);
      }
    } finally {
      claimingRef.current.delete(item.id);
      setClaimingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleConfirmReturnLead = async () => {
    if (!returnTarget || returningLead) return;
    setReturningLead(true);
    try {
      if (API_MODE === 'remote') {
        await request(`/sales/leads/${encodeURIComponent(returnTarget.id)}/return`, {
          method: 'POST',
        });
        setRemoteLeads((prev) =>
          prev
            ? prev.map((l) =>
                l.id === returnTarget.id
                  ? {
                      ...l,
                      status: '待认领',
                      owner: '-',
                      comments: [],
                      salesOwner: '',
                      isMine: false,
                      claimedAt: '-',
                      recycleOverdue: false,
                    }
                  : l
              )
            : prev
        );
      } else {
        setMockReturnedIds((prev) => ({ ...prev, [returnTarget.id]: true }));
      }
      pushToast(`已将「${returnTarget.customer}」退回公海池`, 'success');
      setReturnTarget(null);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '退回公海失败', 'warning');
    } finally {
      setReturningLead(false);
    }
  };

  const closeCreateLead = () => {
    setNewCustomer('');
    setNewTitle('');
    setNewEstimatedWan('');
    setNewNote('');
    setNewSource(leadSources[0] || '原厂生态协同');
    setNewBrand('华为');
    setCreateOpen(false);
  };

  const handleCreateLead = async () => {
    const cus = newCustomer.trim();
    if (!cus || creatingLead) return;
    setCreatingLead(true);
    try {
      const wanVal = Number(newEstimatedWan);
      const cents = Math.round(wanVal * 1_000_000);
      if (wanVal < 0 || !Number.isSafeInteger(cents) || cents / 1_000_000 !== wanVal) {
        pushToast('请核对预估金额', 'warning');
        return;
      }
      const estimatedYuan = cents / 100;
      const res = await createLeadApi({
        customer: cus,
        title: newTitle.trim() || undefined,
        source: newSource,
        vendorBrand: newBrand,
        estimatedAmount: estimatedYuan,
        note: newNote,
      });
      if (res.source === 'fallback') {
        pushToast('线索未保存，请核对后重试', 'warning');
        return;
      }
      if (res.source === 'remote') {
        setRemoteLeads((prev) => (prev ? [res.data, ...prev] : [res.data]));
        pushToast(`已新增线索 ${res.data.code}`, 'success');
      } else {
        addLeadInStore(cus, newSource, newNote);
      }
      closeCreateLead();
      setTab('pool');
    } finally {
      setCreatingLead(false);
    }
  };

  const handleSubmitComment = async () => {
    if (!commentTarget || !commentInput.trim() || submittingComment) return;
    if (API_MODE === 'remote' && commentTarget.status === '待认领') {
      pushToast('请先认领线索后再新增跟进记录', 'warning');
      return;
    }
    const text = commentInput.trim();
    setSubmittingComment(true);
    try {
      const res = await addLeadCommentApi(commentTarget.id, text, { operator: currentUser });
      if (res.source === 'fallback') {
        pushToast('跟进记录未保存，请重试', 'warning');
        return;
      }
      if (res.source === 'mock') {
        commentLeadInStore(commentTarget.id, text);
      }
      if (API_MODE === 'remote' && res.data) {
        setRemoteLeads((prev) =>
          prev
            ? prev.map((l) =>
                l.id === commentTarget.id
                  ? { ...l, recycleOverdue: false, comments: [...l.comments, res.data.entry] }
                  : l
              )
            : prev
        );
      }
      setCommentInput('');
      pushToast('已添加跟进记录', 'success');
    } finally {
      setSubmittingComment(false);
    }
  };

  const openConvertModal = (lead: NormalizedLeadItem) => {
    const matched = customers.find((c) => c.name === lead.customer);
    const preset = inferConvertPreset(lead);
    const shortName =
      matched?.shortName ||
      lead.customer
        .replace(/股份有限公司|有限责任公司|有限公司|集团有限公司|集团/g, '')
        .replace(/^[\u4e00-\u9fa5]{2,3}市/, '')
        .slice(0, 8) ||
      lead.customer.slice(0, 6);
    setConvertTarget(lead);
    setProjName(lead.title ? `${shortName}-${lead.title}` : `${shortName}-${preset.projectSuffix}`);
    setProjBrand(preset.brand);
    setProjRiskType('无风险');
    setProjSignDate(getDefaultSignDate());
    setConvertItems([
      {
        id: `conv-item-${Date.now()}`,
        brand: preset.brand,
        productName: preset.productName,
        invoiceName: '网络与安全设备',
        model: preset.model,
        spec: '标准配置含原厂维保',
        unit: '套',
        qty: 1,
        unitPrice: preset.unitPrice,
        taxRate: 13,
        isStrategic: true,
      },
    ]);
    setManualFallbackAmount(String(preset.unitPrice));
  };

  const addConvertItemRow = () => {
    setConvertItems((prev) => [
      ...prev,
      {
        id: `conv-item-${Date.now()}-${prev.length}`,
        brand: projBrand,
        productName: '',
        invoiceName: '网络与安全设备',
        model: '',
        spec: '',
        unit: '套',
        qty: 1,
        unitPrice: 0,
        taxRate: 13,
        isStrategic: true,
      },
    ]);
  };

  const handleConfirmConvert = async () => {
    if (!convertTarget || !projName.trim() || converting) return;
    if (convertEstimatedAmount <= 0) {
      pushToast('请完善预估设备金额或预签总额', 'warning');
      return;
    }
    setConverting(true);
    try {
      const cleanedItems = convertItems.filter(
        (it) => it.productName.trim() || it.model.trim() || it.unitPrice > 0
      );
      const res = await convertLeadToProjectApi(convertTarget.id, {
        projectName: projName.trim(),
        customerId: convertTarget.customerId,
        customerName: convertTarget.customer,
        brand: projBrand,
        expectedAmount: convertEstimatedAmount,
        expectedSignDate: projSignDate,
        riskType: projRiskType,
        winStatus: '可控',
        items: cleanedItems,
        strategyPlan: convertTarget.comments[convertTarget.comments.length - 1] || '',
        operator: currentUser,
      });

      if (res.source === 'fallback') {
        pushToast('立项失败，请核对客户归属和线索状态', 'warning');
        return;
      }
      if (res.source === 'remote') {
        setRemoteLeads((prev) =>
          prev
            ? prev.map((l) =>
                l.id === convertTarget.id
                  ? { ...l, status: '已转项目', rawStatus: '已转立项', linkedProjectCode: res.data.projectCode }
                  : l
              )
            : prev
        );
        pushToast(`已转立项 ${res.data.projectCode}`, 'success');
      } else {
        convertLeadInStore(convertTarget.id, {
          projectName: projName.trim(),
          brand: projBrand,
          expectedAmount: convertEstimatedAmount,
        });
      }

      setConvertTarget(null);
    } finally {
      setConverting(false);
    }
  };

  const sourceChoices = useMemo(
    () => Array.from(new Set([...leadSources, ...leads.map((l) => l.source)])),
    [leadSources, leads]
  );

  const mobileActiveFilterCount =
    (sourceFilter ? 1 : 0) + (tab === 'mine' && mineStatusFilter !== '全部' ? 1 : 0);

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      {leadLoadFailed && (
        <div role="alert" className="flex items-center justify-center gap-3 bg-amber-50 p-2 text-xs text-amber-900">
          线索更新失败
          <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => void refreshRemoteLeads()}>重新加载</button>
        </div>
      )}
      <MetricBand
        cols={3}
        className="[&>div>div]:!grid-cols-2 sm:[&>div>div]:!grid-cols-3 [&>div>div>*]:min-w-0"
      >
        <MetricTile
          label="公海待认领"
          value={pendingCount}
          unit="条"
          subLabel={`全部线索 ${leads.length} 条`}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="brand"
          active={tab === 'pool'}
          onClick={() => setTab('pool')}
        />
        <MetricTile
          label="我的跟进中"
          value={myFollowingCount}
          unit="条"
          subLabel={myOverdueCount > 0 ? `超期提醒 ${myOverdueCount} 条` : `我的线索共 ${myLeads.length} 条`}
          meta={myOverdueCount > 0 ? `${myOverdueCount} 条待跟进` : undefined}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone={myOverdueCount > 0 ? 'amber' : 'emerald'}
          active={tab === 'mine' && (mineStatusFilter === '跟进中' || mineStatusFilter === '跟进超期')}
          onClick={() => {
            setTab('mine');
            setMineStatusFilter(myOverdueCount > 0 && mineStatusFilter !== '跟进超期' ? '跟进超期' : '跟进中');
          }}
        />
        <MetricTile
          label="线索转立项率"
          value={`${convRate}%`}
          subLabel={`已立项 ${convertedCount} 条`}
          icon={<UserPlus className="h-3.5 w-3.5" />}
          tone="amber"
          progress={convRate}
          className="col-span-2 sm:col-span-1"
        />
      </MetricBand>

      <FilterToolbar className="space-y-2 md:space-y-0">
        {/* 手机端黄金双行工具条：第1行 搜索+筛选+新增，第2行 单行状态页签 */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜客户 / 编码 / 备注"
              widthClass="w-full h-9"
              className="min-w-0 flex-1"
            />
            <button
              type="button"
              aria-expanded={mobileFilterOpen}
              onClick={() => setMobileFilterOpen((v) => !v)}
              className={`oa-btn-filter h-9 shrink-0 px-2.5 text-xs ${
                mobileFilterOpen || mobileActiveFilterCount > 0 ? 'is-on' : ''
              }`}
              aria-label="展开筛选"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>筛选</span>
              {mobileActiveFilterCount > 0 && (
                <span className="oa-filter-cnt">{mobileActiveFilterCount}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="oa-btn-create h-9 shrink-0 px-3 text-xs"
            >
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              新增
            </button>
          </div>

          <div className="no-scrollbar -mx-1 flex items-center justify-between gap-2 overflow-x-auto px-1">
            <SegmentedTabs
              layoutId="leads-tab-mobile"
              value={tab}
              onChange={(v) => {
                setTab(v as 'pool' | 'mine');
                setMineStatusFilter('全部');
              }}
              className="!flex-nowrap w-full [&>button]:flex-1 [&>button]:py-1.5"
              options={[
                { value: 'pool', label: '公海待认领', count: pendingCount },
                { value: 'mine', label: '我的线索', count: myLeads.length },
              ]}
            />
          </div>

          <AnimatePresence initial={false}>
            {mobileFilterOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="flex flex-wrap items-center gap-2 border-t border-[#EDF2F7] pt-2">
                  <div className="min-w-[132px] flex-1">
                    <BluePlatinumSelect
                      ariaLabel="按线索来源筛选"
                      value={sourceFilter}
                      onChange={setSourceFilter}
                      className="w-full"
                      options={[
                        { value: '', label: '全部来源' },
                        ...sourceChoices.map((s) => ({ value: s, label: s })),
                      ]}
                    />
                  </div>
                  {tab === 'mine' && (
                    <div className="min-w-[118px] flex-1">
                      <BluePlatinumSelect
                        ariaLabel="按线索状态筛选"
                        value={mineStatusFilter}
                        onChange={(v) => setMineStatusFilter(v as typeof mineStatusFilter)}
                        className="w-full"
                        options={[
                          { value: '全部', label: '全部状态' },
                          { value: '跟进中', label: '跟进中' },
                          { value: '跟进超期', label: myOverdueCount > 0 ? `跟进超期 (${myOverdueCount})` : '跟进超期' },
                          { value: '已转项目', label: '已转项目' },
                        ]}
                      />
                    </div>
                  )}
                  {mobileActiveFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSourceFilter('');
                        setMineStatusFilter('全部');
                      }}
                      className="oa-btn-ghost h-8 px-2.5 text-xs"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      重置
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 平板与桌面端保持原有单行高密工具条 */}
        <div className="hidden flex-wrap items-center justify-between gap-2.5 md:flex">
          <SegmentedTabs
            layoutId="leads-tab"
            value={tab}
            onChange={(v) => {
              setTab(v as 'pool' | 'mine');
              setMineStatusFilter('全部');
            }}
            options={[
              { value: 'pool', label: '公海待认领', count: pendingCount },
              { value: 'mine', label: '我的线索', count: myLeads.length },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'mine' && (
              <BluePlatinumSelect
                ariaLabel="按线索状态筛选"
                value={mineStatusFilter}
                onChange={(v) => setMineStatusFilter(v as typeof mineStatusFilter)}
                options={[
                  { value: '全部', label: '全部状态' },
                  { value: '跟进中', label: '跟进中' },
                  { value: '跟进超期', label: myOverdueCount > 0 ? `跟进超期 (${myOverdueCount})` : '跟进超期' },
                  { value: '已转项目', label: '已转项目' },
                ]}
              />
            )}
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜索客户、编码或备注"
              widthClass="w-44 lg:w-48"
            />
            <BluePlatinumSelect
              ariaLabel="按线索来源筛选"
              value={sourceFilter}
              onChange={setSourceFilter}
              options={[
                { value: '', label: '全部来源' },
                ...sourceChoices.map((s) => ({ value: s, label: s })),
              ]}
            />
            <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-create h-8 text-xs">
              <span className="oa-btn-orb">
                <DuoPlusStarIcon className="h-3 w-3" />
              </span>
              新增线索
            </button>
          </div>
        </div>
      </FilterToolbar>

      {/* 手机端精工商业卡片流（单层纯白卡 + 浅铂核心微条 + 一键认领/转项目/评论） */}
      <div className="space-y-2.5 px-4 pb-5 pt-3 md:hidden">
        {filtered.length === 0 ? (
          API_MODE === 'remote' && remoteLeads === null && loadingLeads ? (
            <div className="space-y-2.5" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-2.5 rounded-xl border border-[#DCE4F0] bg-white p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 space-y-1.5">
                      <span className="oa-skeleton block h-4 w-3/5 rounded" />
                      <span className="oa-skeleton block h-3 w-2/5 rounded" />
                    </div>
                    <span className="oa-skeleton h-5 w-14 rounded-full" />
                  </div>
                  <div className="grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2.5">
                    <span className="oa-skeleton h-7 rounded" />
                    <span className="oa-skeleton h-7 rounded" />
                    <span className="oa-skeleton h-7 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-[#DCE4F0] bg-white px-4 py-10 text-center">
              <div className="text-sm font-semibold text-slate-700">
                {keyword || sourceFilter || mineStatusFilter !== '全部' ? '暂无匹配线索' : tab === 'pool' ? '公海暂无待认领线索' : '暂无跟进线索'}
              </div>
              {(keyword || sourceFilter || mineStatusFilter !== '全部') && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyword('');
                    setSourceFilter('');
                    setMineStatusFilter('全部');
                  }}
                  className="oa-btn-ghost mt-3 h-9 px-3.5 text-xs active:scale-[0.98]"
                >
                  重置筛选条件
                </button>
              )}
            </div>
          )
        ) : (
          filtered.map((item) => {
            const latestNote = item.comments[item.comments.length - 1];
            const isClaiming = Boolean(claimingIds[item.id]);
            const existingCus = customers.find((c) => c.name === item.customer);
            const displayDate =
              item.claimedAt && item.claimedAt !== '-'
                ? formatIsoDateOnly(item.claimedAt, item.claimedAt)
                : formatIsoDateOnly(item.createdAt, item.createdAt);
            const rawCode = (item.linkedProjectCode || '').trim();
            const displayProjectCode =
              rawCode &&
              !/^sal-p-/i.test(rawCode) &&
              !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawCode)
                ? rawCode
                : '';

            return (
              <article
                key={item.id}
                className={`rounded-xl border bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] ${
                  item.status === '跟进中' && item.recycleOverdue
                    ? 'border-amber-200/90 shadow-[inset_3px_0_0_#D97706]'
                    : 'border-[#DCE4F0]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {item.vendorBrand && isKnownVendor(item.vendorBrand) && (
                        <VendorLogo brand={item.vendorBrand} size="xs" variant="glyph" />
                      )}
                      <h3 className="truncate text-[14px] font-semibold text-slate-900">
                        {item.customer}
                      </h3>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <CodeChip value={item.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      {existingCus && (
                        <span className="rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D46B8]">
                          {existingCus.tier}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {item.isClosed ? (
                      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-inset ring-slate-200">
                        已关闭
                      </span>
                    ) : (
                      <StatusBadge value={item.status === '跟进中' && item.recycleOverdue ? '跟进超期' : item.status} />
                    )}
                  </div>
                </div>

                {(item.title || latestNote) && (
                  <p className="mt-2 line-clamp-2 text-[12px] leading-relaxed text-slate-500">
                    {item.title && item.title !== item.customer
                      ? latestNote
                        ? `${item.title} · ${latestNote}`
                        : item.title
                      : latestNote}
                  </p>
                )}

                <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2.5 text-[11px]">
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400">来源</div>
                    <div className="mt-0.5 truncate font-medium text-slate-700">{item.source}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] text-slate-400">预估金额</div>
                    <div
                      className={`mt-0.5 truncate tabular-nums ${
                        item.estimatedAmountWan !== undefined && item.estimatedAmountWan > 0
                          ? 'font-bold text-[#2356D8]'
                          : 'font-medium text-slate-400'
                      }`}
                    >
                      {item.estimatedAmountWan !== undefined && item.estimatedAmountWan > 0
                        ? `¥${item.estimatedAmountWan.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}万`
                        : '—'}
                    </div>
                  </div>
                  <div className="min-w-0 text-right">
                    <div className="text-[10px] text-slate-400">
                      {tab === 'pool' ? '入池日期' : '认领/创建'}
                    </div>
                    <div className="mt-0.5 truncate font-medium tabular-nums text-slate-600">
                      {displayDate}
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#EDF2F7] pt-2.5">
                  <div className="min-w-0 text-xs text-slate-600">
                    {item.owner !== '-' ? (
                      <AvatarChip name={item.owner} showName size="sm" />
                    ) : (
                      <span className="text-[11.5px] text-slate-400">待分配</span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCommentTargetId(item.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs font-medium tabular-nums text-slate-600 active:bg-[#F1F5F9]"
                      title="跟进记录"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>{item.comments.length}</span>
                    </button>

                    {item.isClosed ? (
                      <span className="text-[11px] text-slate-400">已归档</span>
                    ) : item.status === '待认领' ? (
                      <button
                        type="button"
                        disabled={isClaiming}
                        onClick={() => void handleClaimLead(item)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#2356D8] px-3.5 text-xs font-semibold text-white shadow-sm transition active:bg-[#1B44B0] disabled:opacity-60"
                      >
                        {isClaiming && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>{isClaiming ? '认领中' : '立即认领'}</span>
                      </button>
                    ) : item.status === '跟进中' ? (
                      <>
                        {isMyLead(item) && (
                          <button
                            type="button"
                            onClick={() => setReturnTarget(item)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-xs font-medium text-slate-600 transition active:bg-[#F1F5F9]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>退回公海</span>
                          </button>
                        )}
                        <ActionPill
                          onClick={() => openConvertModal(item)}
                          className="!min-h-[36px] !px-3.5"
                        >
                          转立项
                        </ActionPill>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/application/sales/projectManage?q=${encodeURIComponent(
                              displayProjectCode || item.customer.slice(0, 6)
                            )}`
                          )
                        }
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-emerald-50 px-3 text-xs font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200"
                      >
                        <span>{displayProjectCode || '查看项目'}</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-[11.5px] tabular-nums text-slate-500">
          <span>
            显示 <strong className="text-slate-900">{filtered.length}</strong> /{' '}
            {tab === 'pool' ? pendingCount : myLeads.length} 条
          </span>
          <div className="flex items-center gap-3">
            <span>
              待认领 <strong className="text-[#2356D8]">{pendingCount}</strong>
            </span>
            <span>
              已立项 <strong className="text-[#0F8A5F]">{convertedCount}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* 平板端优先级列分层 + 桌面端完整宽表 */}
      <DataTableCard className="hidden md:block">
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-[13px] lg:min-w-[860px]">
            <thead>
              <tr>
                <SortableTh
                  label="编码"
                  sortKey="code"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-5 pr-3"
                />
                <th className="px-3 py-2.5">客户名称与最新跟进</th>
                <th className="hidden whitespace-nowrap px-3 py-2.5 lg:table-cell">来源</th>
                <SortableTh
                  label="状态"
                  sortKey="status"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap px-3 py-2.5">负责人</th>
                <SortableTh
                  label={tab === 'pool' ? '入池日期' : '认领 / 创建日期'}
                  sortKey="createdAt"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="hidden px-3 xl:table-cell"
                />
                <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                API_MODE === 'remote' && remoteLeads === null && loadingLeads ? (
                  <TableSkeletonRows cols={7} rows={6} />
                ) : (
                  <TableEmptyState
                    colSpan={7}
                    title={keyword || sourceFilter || mineStatusFilter !== '全部' ? '暂无匹配线索' : tab === 'pool' ? '公海暂无待认领线索' : '暂无跟进线索'}
                    onReset={
                      keyword || sourceFilter || mineStatusFilter !== '全部'
                        ? () => {
                            setKeyword('');
                            setSourceFilter('');
                            setMineStatusFilter('全部');
                          }
                        : undefined
                    }
                  />
                )
              ) : (
                filtered.map((item) => {
                  const latestNote = item.comments[item.comments.length - 1];
                  const isClaiming = Boolean(claimingIds[item.id]);
                  const existingCus = customers.find((c) => c.name === item.customer);
                  const displayDate =
                    item.claimedAt && item.claimedAt !== '-'
                      ? formatIsoDateOnly(item.claimedAt, item.claimedAt)
                      : formatIsoDateOnly(item.createdAt, item.createdAt);

                  const isOverdue = !item.isClosed && item.status === '跟进中' && Boolean(item.recycleOverdue);
                  return (
                    <tr
                      key={item.id}
                      className={`oa-row group ${isOverdue ? 'bg-amber-50/25 shadow-[inset_3px_0_0_#D97706]' : ''}`}
                    >
                      <td className="whitespace-nowrap pl-5 pr-3 py-3">
                        <CodeChip value={item.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      </td>
                      <td className="max-w-[340px] px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                            {item.customer}
                          </span>
                          {item.vendorBrand && isKnownVendor(item.vendorBrand) && (
                            <VendorLogo brand={item.vendorBrand} size="xs" variant="glyph" />
                          )}
                          {existingCus && (
                            <span className="shrink-0 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D46B8]">
                              {existingCus.tier}
                            </span>
                          )}
                          {item.estimatedAmountWan !== undefined && item.estimatedAmountWan > 0 && (
                            <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[#2356D8]">
                              ¥{item.estimatedAmountWan.toFixed(1)}万
                            </span>
                          )}
                        </div>
                        {(item.title || latestNote) && (
                          <div
                            className="mt-0.5 truncate text-[11px] text-slate-400"
                            title={latestNote || item.title}
                          >
                            {item.title && item.title !== item.customer
                              ? latestNote
                                ? `${item.title} · ${latestNote}`
                                : item.title
                              : latestNote}
                          </div>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 lg:table-cell">
                        <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                          {item.source}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {item.isClosed ? (
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-500 ring-1 ring-inset ring-slate-200">
                            已关闭
                          </span>
                        ) : (
                          <StatusBadge value={item.status === '跟进中' && item.recycleOverdue ? '跟进超期' : item.status} />
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                        {item.owner !== '-' ? (
                          <AvatarChip name={item.owner} showName />
                        ) : (
                          <span className="text-slate-400">待分配</span>
                        )}
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-400 xl:table-cell">
                        {displayDate}
                      </td>
                      <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setCommentTargetId(item.id)}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs tabular-nums text-slate-500 transition hover:bg-[#EDF2F7] hover:text-slate-900"
                            title="查看与添加跟进评论"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            {item.comments.length}
                          </button>

                          {item.isClosed ? (
                            <span className="text-[11px] text-slate-400">已归档</span>
                          ) : item.status === '待认领' ? (
                            <button
                              type="button"
                              disabled={isClaiming}
                              onClick={() => void handleClaimLead(item)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#2356D8] px-3 py-1 text-xs font-medium text-white shadow-sm transition hover:bg-[#1B44B0] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isClaiming && <Loader2 className="h-3 w-3 animate-spin" />}
                              <span>{isClaiming ? '认领中' : '认领'}</span>
                            </button>
                          ) : item.status === '跟进中' ? (
                            <>
                              {isMyLead(item) && (
                                <button
                                  type="button"
                                  onClick={() => setReturnTarget(item)}
                                  className="inline-flex items-center gap-1 rounded-full border border-[#DCE3EE] bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-amber-300 hover:bg-amber-50 hover:text-[#B45309]"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>退回公海</span>
                                </button>
                              )}
                              <ActionPill onClick={() => openConvertModal(item)}>转立项</ActionPill>
                            </>
                          ) : (() => {
                            const rawCode = (item.linkedProjectCode || '').trim();
                            const displayCode =
                              rawCode &&
                              !/^sal-p-/i.test(rawCode) &&
                              !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                                rawCode
                              )
                                ? rawCode
                                : '';
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/application/sales/projectManage?q=${encodeURIComponent(
                                      displayCode || item.customer.slice(0, 6)
                                    )}`
                                  )
                                }
                                className={`inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200 transition hover:bg-emerald-100 ${
                                  displayCode ? 'font-mono' : ''
                                }`}
                              >
                                <span>{displayCode || '查看项目'}</span>
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                            );
                          })()}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TableFooter
          total={tab === 'pool' ? pendingCount : myLeads.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '公海待认领', value: `${pendingCount} 条`, tone: 'brand' },
            { label: '已转立项', value: `${convertedCount} 条`, tone: 'emerald' },
          ]}
        />
      </DataTableCard>

      {/* 新增线索弹窗 */}
      <Modal
        open={createOpen}
        onClose={() => { if (!creatingLead) closeCreateLead(); }}
        title="新增公海线索"
        footer={
          <>
            <button type="button" disabled={creatingLead} onClick={closeCreateLead} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={!newCustomer.trim() || creatingLead}
              onClick={() => void handleCreateLead()}
              className="oa-btn-brand text-xs disabled:opacity-50"
            >
              {creatingLead ? '保存中...' : '保存入池'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">客户名称 *</label>
              <input
                value={newCustomer}
                onChange={(e) => setNewCustomer(e.target.value)}
                aria-label="客户名称"
                placeholder="输入客户全称"
                className="oa-input"
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">线索主题</label>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                aria-label="线索主题"
                placeholder="如：核心网安全升级"
                className="oa-input"
              />
            </div>
          </div>

          <AnimatePresence initial={false}>
            {createCollisionMatches && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                {checkingCollision ? (
                  <div className="flex items-center gap-1.5 rounded-lg bg-[#F7F9FC] px-3 py-1.5 text-[11px] text-slate-500">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" />
                    <span>正在检索撞单记录…</span>
                  </div>
                ) : createCollisionMatches.matchedLeads.length > 0 ||
                createCollisionMatches.matchedProjects.length > 0 ||
                createCollisionMatches.matchedCustomers.length > 0 ||
                remoteCollisionMatches.length > 0 ? (
                  <div className="space-y-1.5 rounded-lg border border-amber-200/90 bg-amber-50/65 px-3 py-2 text-[11px] text-amber-950">
                    <div className="flex items-center gap-1.5 font-semibold text-[#B45309]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                      <span>撞单检索提醒：发现同名或相似客户记录</span>
                    </div>
                    {remoteCollisionMatches.slice(0, 3).map((m) => (
                      <div key={`remote-${m.id}`} className="flex items-center justify-between gap-2 text-slate-700">
                        <span className="truncate">
                          {m.type} · <strong>{m.companyName}</strong>
                        </span>
                        <span className="shrink-0 text-slate-500">{m.ownerName || '已有归属'}</span>
                      </div>
                    ))}
                    {createCollisionMatches.matchedLeads.map((l) => (
                      <div key={l.id} className="flex items-center justify-between gap-2 text-slate-700">
                        <span className="truncate">
                          线索 · <strong>{l.customer}</strong>（{l.status}）
                        </span>
                        <span className="shrink-0 text-slate-500">
                          {l.owner !== '-' ? l.owner : '公海待认领'}
                        </span>
                      </div>
                    ))}
                    {createCollisionMatches.matchedProjects.map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2 text-slate-700">
                        <span className="truncate">
                          在跟项目 · <strong>{p.name}</strong>（{p.stage}）
                        </span>
                        <span className="shrink-0 tabular-nums text-slate-500">
                          {p.salesOwner} · ¥{(p.expectedAmount / 10000).toFixed(1)}万
                        </span>
                      </div>
                    ))}
                    {createCollisionMatches.matchedCustomers.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-2 text-slate-600">
                        <span className="truncate">
                          已有客户档案 · {c.name}（{c.tier}）
                        </span>
                        <span className="shrink-0 text-slate-500">归属 {c.salesOwner}</span>
                      </div>
                    ))}
                  </div>
                ) : collisionFailed ? (
                  <div role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    查重失败，请核对客户名称后重试
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50/70 px-3 py-1.5 text-[11px] font-medium text-[#0F8A5F]">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>未发现重名线索或在跟项目</span>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">线索来源</label>
              <BluePlatinumSelect
                ariaLabel="选择线索来源"
                compact={false}
                value={newSource}
                onChange={setNewSource}
                options={sourceChoices.map((s) => ({ value: s, label: s }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">意向品牌</label>
              <BluePlatinumSelect
                ariaLabel="选择意向品牌"
                compact={false}
                value={newBrand}
                onChange={setNewBrand}
                options={CONVERT_BRANDS.map((b) => ({ value: b, label: b }))}
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">预估金额（万）</label>
              <input
                type="number"
                min={0}
                step="0.000001"
                value={newEstimatedWan}
                onChange={(e) => setNewEstimatedWan(e.target.value)}
                aria-label="预估金额（万）"
                placeholder="如：50"
                className="oa-input tabular-nums"
              />
            </div>
          </div>
          {API_MODE !== 'remote' && <div>
            <label className="mb-1.5 block font-medium text-slate-600">初步需求说明</label>
            <textarea
              rows={3}
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              aria-label="初步需求说明"
              placeholder="记录产品意向、预算量级或关键联系人"
              className="oa-input"
            />
          </div>}
        </div>
      </Modal>

      {/* 跟进评论弹窗 */}
      <Modal
        open={Boolean(commentTarget)}
        onClose={() => {
          if (submittingComment) return;
          setCommentInput('');
          setCommentTargetId(null);
        }}
        title={`跟进记录 · ${commentTarget?.customer || ''}`}
        footerLeft={
          <span className="text-[11px] text-slate-400">
            共 <span className="font-semibold tabular-nums text-slate-600">{commentTarget?.comments.length || 0}</span> 条 · Ctrl+Enter 发送
          </span>
        }
        footer={
          <button
            type="button"
            disabled={!commentInput.trim() || submittingComment}
            onClick={() => void handleSubmitComment()}
            className="oa-btn-brand text-xs disabled:opacity-50"
          >
            {submittingComment ? '发送中...' : '发送跟进'}
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div role="log" aria-label="跟进记录" ref={commentLog} className="max-h-60 divide-y divide-[#EDF2F7] overflow-y-auto pr-1">
            {commentTarget?.comments.length ? (
              commentTarget.comments.map((raw, idx) => {
                const parsed = parseCommentEntry(raw);
                return (
                  <div key={`${idx}-${raw.slice(0, 12)}`} className="py-2.5">
                    {parsed.author && (
                      <div className="mb-1 flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-800">{parsed.author}</span>
                        <span className="tabular-nums text-slate-400">{parsed.date}</span>
                      </div>
                    )}
                    <div className="whitespace-pre-wrap break-words leading-relaxed text-slate-700">{parsed.body}</div>
                  </div>
                );
              })
            ) : (
              <div className="py-6 text-center text-slate-400">暂无跟进记录</div>
            )}
          </div>
          <textarea
            aria-label="跟进内容"
            rows={3}
            value={commentInput}
            onChange={(e) => setCommentInput(e.target.value)}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleSubmitComment();
              }
            }}
            placeholder="记录拜访进展、需求变化或下一步计划..."
            className="oa-input"
          />
        </div>
      </Modal>

      {/* 一键转正式立项弹窗（带入客户与预估产品设备信息） */}
      <Modal
        open={Boolean(convertTarget)}
        onClose={() => { if (!converting) setConvertTarget(null); }}
        title="转为正式销售项目"
        maxWidthClass="max-w-3xl"
        footerLeft={
          <div className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs sm:w-auto">
            <span className="text-slate-500">预签总金额</span>
            <span className="text-sm font-bold tabular-nums text-[#2356D8]">
              ¥{convertEstimatedAmount.toLocaleString('zh-CN')}
            </span>
            <span className="text-[11px] tabular-nums text-slate-400">
              （¥{(convertEstimatedAmount / 10000).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}万）
            </span>
          </div>
        }
        footer={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
            <button
              type="button"
              disabled={converting}
              onClick={() => setConvertTarget(null)}
              className="oa-btn-ghost min-h-[36px] justify-center text-xs sm:min-h-[32px]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!projName.trim() || converting}
              onClick={() => void handleConfirmConvert()}
              className="oa-btn-brand min-h-[36px] justify-center text-xs disabled:opacity-50 sm:min-h-[32px]"
            >
              {converting ? '立项中...' : '确认立项'}
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {/* 带入客户信息概览条 */}
          <div className="flex items-start gap-2.5 border-b border-[#EDF2F7] pb-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8]">
              <Building2 className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                <span className="break-words">{convertTarget?.customer}</span>
                <span className="shrink-0 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
                  {matchedConvertCustomer ? `${matchedConvertCustomer.tier} · 已有档案` : '新客户'}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                <span>
                  来源：{convertTarget?.source}
                  {matchedConvertCustomer ? ` · 归属：${matchedConvertCustomer.salesOwner}` : ''}
                </span>
                {isKnownVendor(projBrand) && <VendorLogo brand={projBrand} size="xs" variant="pill" />}
              </div>
            </div>
          </div>

          {convertCollisionProjects.length > 0 && (
            <div className="space-y-1 rounded-lg border border-amber-200/90 bg-amber-50/65 px-3 py-2 text-[11px] text-amber-950">
              <div className="flex items-center gap-1.5 font-semibold text-[#B45309]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                <span>该客户已有 {convertCollisionProjects.length} 个在跟项目，请核对避免重复立项</span>
              </div>
              {convertCollisionProjects.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 text-slate-700">
                  <span className="truncate font-medium">{p.name}</span>
                  <span className="shrink-0 tabular-nums text-slate-500">
                    {p.salesOwner} · {p.stage} · ¥{(p.expectedAmount / 10000).toFixed(1)}万
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-600">项目名称 *</label>
              <input aria-label="项目名称" value={projName} onChange={(e) => setProjName(e.target.value)} className="oa-input" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">主品牌</label>
              <VendorSelect
                ariaLabel="选择项目主品牌"
                value={projBrand}
                brands={CONVERT_BRANDS}
                onChange={(nextBrand) => {
                  setProjBrand(nextBrand);
                  setConvertItems((prev) =>
                    prev.map((it, idx) => (idx === 0 ? { ...it, brand: nextBrand } : it))
                  );
                }}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">预计签约日</label>
              <input
                aria-label="预计签约日"
                type="date"
                value={projSignDate}
                onChange={(e) => setProjSignDate(e.target.value)}
                className="oa-input tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">风险类型</label>
              <BluePlatinumSelect
                ariaLabel="选择风险类型"
                compact={false}
                value={projRiskType}
                onChange={(v) => setProjRiskType(v as ProjectRecord['riskType'])}
                options={riskOptions.map((r) => ({ value: r, label: r }))}
              />
            </div>
            {convertItems.length === 0 && (
              <div>
                <label className="mb-1 block font-medium text-slate-600">预签金额（元）</label>
                <input
                  aria-label="预签金额（元）"
                  type="number"
                  min={0}
                  step="0.01"
                  value={manualFallbackAmount}
                  onChange={(e) => setManualFallbackAmount(e.target.value)}
                  className="oa-input tabular-nums"
                />
              </div>
            )}
          </div>

          {/* 预估设备清单（实时精确累加） */}
          <div className="border-t border-[#EDF2F7] pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Package className="h-3.5 w-3.5 text-[#0F8A5F]" />
                预估设备清单
              </span>
              <button type="button" onClick={addConvertItemRow} className="oa-btn-subtle h-7 px-2.5 text-[11px]">
                <Plus className="h-3 w-3" />
                新增设备行
              </button>
            </div>

            {convertItems.length > 0 ? (
              <>
                {/* 手机端堆叠式设备行编辑卡 */}
                <div className="divide-y divide-[#EDF2F7] overflow-hidden rounded-xl border border-[#E2E8F0] bg-white md:hidden">
                  {convertItems.map((it, idx) => {
                    const rowSub = calculateEquipmentTotal([it]);
                    return (
                      <div key={it.id} className="space-y-2 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold tabular-nums text-slate-700">
                            第 {idx + 1} 项 · 小计 ¥{rowSub.toLocaleString('zh-CN')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setConvertItems((prev) => prev.filter((x) => x.id !== it.id))}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-[#DC2626]"
                            title="删除设备行"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="mb-0.5 block text-[10.5px] text-slate-500">品牌</label>
                            <VendorSelect
                              size="small"
                              value={it.brand}
                              brands={DEFAULT_VENDOR_BRANDS}
                              onChange={(brandVal) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, brand: brandVal } : x))
                                )
                              }
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10.5px] text-slate-500">型号</label>
                            <input
                              value={it.model}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, model: e.target.value } : x))
                                )
                              }
                              aria-label="规格型号"
                              placeholder="规格型号"
                              className="oa-input h-8 px-2 py-0 font-mono text-xs"
                            />
                          </div>
                          <div className="col-span-2">
                            <label className="mb-0.5 block text-[10.5px] text-slate-500">产品名称</label>
                            <input
                              value={it.productName}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, productName: e.target.value } : x))
                                )
                              }
                              aria-label="产品名称"
                              placeholder="设备名称"
                              className="oa-input h-8 px-2 py-0 text-xs"
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10.5px] text-slate-500">数量</label>
                            <MoneyInput
                              prefix=""
                              step="1"
                              min={1}
                              value={it.qty}
                              onChange={(raw) =>
                                setConvertItems((prev) =>
                                  prev.map((x) =>
                                    x.id === it.id ? { ...x, qty: Math.max(1, Number(raw) || 1) } : x
                                  )
                                )
                              }
                            />
                          </div>
                          <div>
                            <label className="mb-0.5 block text-[10.5px] text-slate-500">单价 (元)</label>
                            <MoneyInput
                              value={it.unitPrice}
                              onChange={(raw) =>
                                setConvertItems((prev) =>
                                  prev.map((x) =>
                                    x.id === it.id
                                      ? { ...x, unitPrice: Math.max(0, Number(raw) || 0) }
                                      : x
                                  )
                                )
                              }
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden overflow-x-auto rounded-xl border border-[#DCE4F0] bg-white md:block">
                  <table className="oa-table min-w-[580px] text-xs">
                  <thead>
                    <tr>
                      <th className="w-[122px] py-2 pl-2.5 pr-1.5">原厂品牌</th>
                      <th className="px-1.5 py-2">产品名称</th>
                      <th className="w-[128px] px-1.5 py-2">规格型号</th>
                      <th className="w-16 px-1.5 py-2 text-right">数量</th>
                      <th className="w-28 px-1.5 py-2 text-right">单价</th>
                      <th className="w-24 px-2 py-2 text-right">小计</th>
                      <th className="w-8 py-2 pr-1.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {convertItems.map((it) => {
                      const rowSub = calculateEquipmentTotal([it]);
                      return (
                        <tr key={it.id} className="group/row transition-colors hover:bg-[#F8FAFF]/75">
                          <td className="py-1.5 pl-2.5 pr-1.5">
                            <VendorSelect
                              size="small"
                              surface="ghost"
                              value={it.brand}
                              brands={DEFAULT_VENDOR_BRANDS}
                              onChange={(brandVal) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, brand: brandVal } : x))
                                )
                              }
                            />
                          </td>
                          <td className="px-1.5 py-1.5">
                            <input
                              value={it.productName}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, productName: e.target.value } : x))
                                )
                              }
                              aria-label="产品名称"
                              placeholder="设备名称"
                              className="oa-cell-input h-7 font-medium text-slate-900"
                            />
                          </td>
                          <td className="px-1.5 py-1.5">
                            <input
                              value={it.model}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, model: e.target.value } : x))
                                )
                              }
                              aria-label="规格型号"
                              placeholder="规格型号"
                              className="oa-cell-input h-7 font-mono text-[11px] text-slate-600"
                            />
                          </td>
                          <td className="px-1.5 py-1.5">
                            <MoneyInput
                              surface="cell"
                              prefix=""
                              step="1"
                              min={1}
                              value={it.qty}
                              onChange={(raw) =>
                                setConvertItems((prev) =>
                                  prev.map((x) =>
                                    x.id === it.id ? { ...x, qty: Math.max(1, Number(raw) || 1) } : x
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="px-1.5 py-1.5">
                            <MoneyInput
                              surface="cell"
                              value={it.unitPrice}
                              onChange={(raw) =>
                                setConvertItems((prev) =>
                                  prev.map((x) =>
                                    x.id === it.id
                                      ? { ...x, unitPrice: Math.max(0, Number(raw) || 0) }
                                      : x
                                  )
                                )
                              }
                              inputClassName="font-semibold"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900">
                            ¥{rowSub.toLocaleString('zh-CN')}
                          </td>
                          <td className="py-1.5 pr-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => setConvertItems((prev) => prev.filter((x) => x.id !== it.id))}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 opacity-65 transition hover:bg-rose-50 hover:text-[#DC2626] group-hover/row:opacity-100"
                              title="删除设备行"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                </div>
              </>
            ) : (
              <div className="py-3 text-center text-[11px] text-slate-400">
                暂无设备行，将使用上方预签金额立项
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* 退回公海确认弹窗 */}
      <Modal
        open={Boolean(returnTarget)}
        onClose={() => {
          if (!returningLead) setReturnTarget(null);
        }}
        title="退回公海线索池"
        maxWidthClass="max-w-sm"
        footer={
          <>
            <button
              type="button"
              disabled={returningLead}
              onClick={() => setReturnTarget(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={returningLead}
              onClick={() => void handleConfirmReturnLead()}
              className="oa-btn-brand bg-[#D97706] text-xs hover:bg-[#B45309] disabled:opacity-50"
            >
              {returningLead ? '处理中...' : '确认退回公海'}
            </button>
          </>
        }
      >
        <div className="space-y-2 text-xs text-slate-600">
          <p>
            确认将 <strong className="break-words text-slate-900">{returnTarget?.customer}</strong> 退回公海？
          </p>
          <p className="text-[11.5px] text-slate-500">
            退回后，其他销售可认领这条线索。
          </p>
        </div>
      </Modal>
    </PageShell>
  );
};
