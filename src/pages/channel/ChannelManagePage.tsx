import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRightLeft,
  Award,
  BadgeCheck,
  Ban,
  Building2,
  CheckCircle2,
  Clock3,
  CreditCard,
  Crown,
  Download,
  Lock,
  MessageSquarePlus,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  X,
} from 'lucide-react';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { maskPhone } from '@/components/common/PermissionGuard';
import { VENDOR_REGISTRY, VendorLogo } from '@/components/common/VendorLogo';
import { DuoPaperJetIcon } from '@/components/common/ArtisanIcons';
import { RingGauge } from '@/components/ui/DataVizKit';
import {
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
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useViewport } from '@/hooks/useViewport';
import {
  assetChannelApi,
  canonicalBrandName,
  getChannelCreditProfile,
} from '@/services/api/assetChannel.api';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
import { API_MODE, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';
import type { ChannelPartnerRecord } from '@/types/oa';
import { getTodayStr } from '@/utils/date';
import { exportSafeCsv } from '@/utils/exportCsv';

interface ChannelManagePageProps {
  mode?: 'archive' | 'operation';
}

type NormalizedChannelRecord = ChannelPartnerRecord & {
  remoteCreditLimitWan?: number;
};

const CHANNEL_BRAND_OPTIONS = Object.keys(VENDOR_REGISTRY).slice(0, 10);

const OWNER_ID_NAME_MAP: Record<string, string> = {
  'user:admin': '向望俊',
  'user:xiangwangjun': '向望俊',
  'user:chenzy': '陈志远',
  'user:wanghy': '王海洋',
  'user:fangm': '方明',
  'user:lijh': '李嘉豪',
  'user:wusq': '吴思琪',
  'user:sunxm': '孙晓梅',
};

interface ChannelTierPolicy {
  rebatePct: number;
  defaultTargetWan: number;
  creditDays: number;
}

interface ChannelCrmPolicy {
  channelInactiveWarnDays: number;
  byTier: Record<ChannelPartnerRecord['tier'], ChannelTierPolicy>;
}

const CRM_RULE_STORAGE_KEY = 'zhonganoa_rule_set_crm_v1';

const DEFAULT_CHANNEL_CRM_POLICY: ChannelCrmPolicy = {
  channelInactiveWarnDays: 14,
  byTier: {
    金牌总代: { rebatePct: 6, defaultTargetWan: 1200, creditDays: 90 },
    核心银牌: { rebatePct: 5, defaultTargetWan: 600, creditDays: 60 },
    认证伙伴: { rebatePct: 4, defaultTargetWan: 100, creditDays: 30 },
  },
};

function parseChannelCrmPolicy(raw: unknown): ChannelCrmPolicy {
  const source =
    raw &&
    typeof raw === 'object' &&
    'payload' in raw &&
    (raw as { payload?: unknown }).payload &&
    typeof (raw as { payload?: unknown }).payload === 'object'
      ? ((raw as { payload: Record<string, unknown> }).payload)
      : raw && typeof raw === 'object'
      ? (raw as Record<string, unknown>)
      : {};

  const warnDays = Number(source.channelInactiveWarnDays);
  const byTier: Record<ChannelPartnerRecord['tier'], ChannelTierPolicy> = {
    金牌总代: { ...DEFAULT_CHANNEL_CRM_POLICY.byTier.金牌总代 },
    核心银牌: { ...DEFAULT_CHANNEL_CRM_POLICY.byTier.核心银牌 },
    认证伙伴: { ...DEFAULT_CHANNEL_CRM_POLICY.byTier.认证伙伴 },
  };
  if (Array.isArray(source.channelRebateRates)) {
    for (const item of source.channelRebateRates) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const tier = normalizeChannelTier(r.level);
      const pct = Number(r.rebatePct);
      const target = Number(r.defaultTargetWan);
      const days = Number(r.creditDays);
      byTier[tier] = {
        rebatePct: Number.isFinite(pct) && pct >= 0 ? pct : byTier[tier].rebatePct,
        defaultTargetWan:
          Number.isFinite(target) && target > 0 ? Math.round(target) : byTier[tier].defaultTargetWan,
        creditDays: Number.isFinite(days) && days >= 0 ? Math.round(days) : byTier[tier].creditDays,
      };
    }
  }
  return {
    channelInactiveWarnDays:
      Number.isFinite(warnDays) && warnDays > 0
        ? Math.round(warnDays)
        : DEFAULT_CHANNEL_CRM_POLICY.channelInactiveWarnDays,
    byTier,
  };
}

function formatRebatePct(pct: number): string {
  return `${Number(pct).toFixed(1)}%`;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toWanFromYuan(value: unknown): number | null {
  const n = toFiniteNumber(value);
  if (n === null || n < 0) return null;
  if (n === 0) return 0;
  const wan = n / 10000;
  return Number.isInteger(wan) ? wan : Number(wan.toFixed(1));
}

function toDateOnly(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : trimmed.slice(0, 10);
}

function computeOverdueDays(dateStr: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return 0;
  const [y, m, d] = dateStr.split('-').map(Number);
  const visitMs = new Date(y, (m || 1) - 1, d || 1).getTime();
  const [ty, tm, td] = getTodayStr().split('-').map(Number);
  const todayMs = new Date(ty, (tm || 1) - 1, td || 1).getTime();
  if (!Number.isFinite(visitMs) || !Number.isFinite(todayMs)) return 0;
  return Math.max(0, Math.floor((todayMs - visitMs) / 86400000));
}

function normalizeChannelTier(raw: unknown): ChannelPartnerRecord['tier'] {
  const val = typeof raw === 'string' ? raw.trim() : '';
  const lower = val.toLowerCase();
  if (val === '金牌总代' || val === '金牌' || lower === 'gold' || lower === 'gold_partner') {
    return '金牌总代';
  }
  if (val === '核心银牌' || val === '银牌' || lower === 'silver' || lower === 'silver_partner') {
    return '核心银牌';
  }
  if (
    val === '认证伙伴' ||
    val === '认证渠道' ||
    lower === 'certified' ||
    lower === 'partner'
  ) {
    return '认证伙伴';
  }
  return '认证伙伴';
}

function normalizeChannelStatus(raw: unknown): ChannelPartnerRecord['status'] {
  const val = typeof raw === 'string' ? raw.trim() : '';
  const lower = val.toLowerCase();
  if (
    val === '合作中' ||
    val === '正常合作' ||
    val === '生效中' ||
    lower === 'active' ||
    lower === 'normal' ||
    lower === 'enabled'
  ) {
    return '合作中';
  }
  if (
    val === '预警跟进' ||
    val === '超期预警' ||
    lower === 'warning' ||
    lower === 'warn' ||
    lower === 'overdue'
  ) {
    return '预警跟进';
  }
  if (
    val === '准入审核' ||
    val === '待审核' ||
    lower === 'pending' ||
    lower === 'review' ||
    lower === 'audit'
  ) {
    return '准入审核';
  }
  if (
    val === '已冻结' ||
    val === '暂停合作' ||
    val === '已停用' ||
    lower === 'inactive' ||
    lower === 'disabled' ||
    lower === 'frozen'
  ) {
    return '已冻结';
  }
  return '合作中';
}

function normalizeChannelRegion(raw: unknown): ChannelPartnerRecord['region'] {
  const val = typeof raw === 'string' ? raw.trim() : '';
  if (val === '华南大区' || val.includes('华南')) return '华南大区';
  if (val === '华东大区' || val.includes('华东')) return '华东大区';
  if (val === '华北大区' || val.includes('华北')) return '华北大区';
  if (val === '西南大区' || val.includes('西南')) return '西南大区';
  return '华南大区';
}

function normalizeChannelRecord(
  raw: unknown,
  policy: ChannelCrmPolicy = DEFAULT_CHANNEL_CRM_POLICY,
  ownerNameLookup: Record<string, string> = OWNER_ID_NAME_MAP
): NormalizedChannelRecord {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const tier = normalizeChannelTier(r.tier ?? r.level);
  const region = normalizeChannelRegion(r.region);
  const status = normalizeChannelStatus(r.status);
  const tierPolicy = policy.byTier[tier];

  const explicitActual = toFiniteNumber(r.actualAmount);
  const outputWan = toWanFromYuan(r.annualOutput);
  const actualAmount = Math.max(0, explicitActual ?? outputWan ?? 0);

  const explicitCreditWan = toFiniteNumber(r.creditLimitWan);
  const creditWanFromYuan = toWanFromYuan(r.creditLimit);
  const remoteCreditLimitWan = explicitCreditWan ?? creditWanFromYuan ?? undefined;

  const explicitTarget = toFiniteNumber(r.annualTarget);
  const derivedTarget = Math.max(
    tierPolicy.defaultTargetWan,
    actualAmount > 0 ? Math.round((actualAmount * 1.12) / 10) * 10 : tierPolicy.defaultTargetWan
  );
  const annualTarget =
    explicitTarget !== null && explicitTarget > 0 ? explicitTarget : derivedTarget;

  const rawCreditLevel = typeof r.creditLevel === 'string' ? r.creditLevel.trim().toUpperCase() : '';
  const creditLevel: ChannelPartnerRecord['creditLevel'] =
    rawCreditLevel === 'AAA' || rawCreditLevel === 'AA' || rawCreditLevel === 'A'
      ? rawCreditLevel
      : remoteCreditLimitWan !== undefined
      ? remoteCreditLimitWan >= 200
        ? 'AAA'
        : remoteCreditLimitWan >= 100
        ? 'AA'
        : 'A'
      : tier === '金牌总代'
      ? 'AAA'
      : tier === '核心银牌'
      ? 'AA'
      : 'A';

  const ownerIdRaw = typeof r.ownerId === 'string' ? r.ownerId.trim() : '';
  const ownerRaw =
    typeof r.owner === 'string' && r.owner.trim()
      ? r.owner.trim()
      : typeof r.ownerName === 'string' && r.ownerName.trim()
      ? r.ownerName.trim()
      : ownerNameLookup[ownerIdRaw] ||
        (ownerIdRaw && !ownerIdRaw.startsWith('user:') ? ownerIdRaw : '') ||
        '渠道运营';

  const lastFollowAt = toDateOnly(r.lastFollowAt ?? r.lastVisitAt);
  const explicitOverdue = toFiniteNumber(r.overdueFollowDays);
  const overdueFollowDays =
    explicitOverdue !== null && explicitOverdue >= 0
      ? Math.round(explicitOverdue)
      : lastFollowAt
      ? computeOverdueDays(lastFollowAt)
      : 0;

  const brands = Array.isArray(r.brands)
    ? r.brands.map((b) => String(b).trim()).filter(Boolean)
    : [];

  const followLogs = Array.isArray(r.followLogs)
    ? r.followLogs
        .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === 'object'))
        .map((l, idx) => ({
          id: String(l.id ?? `fl-${idx}`),
          date: toDateOnly(l.date ?? l.createdAt) || getTodayStr(),
          operator: String(
            l.operator ?? ownerNameLookup[String(l.operatorId ?? '')] ?? '渠道运营'
          ),
          content: String(l.content ?? ''),
        }))
    : [];

  const rebateRate =
    typeof r.rebateRate === 'string' && r.rebateRate.trim()
      ? r.rebateRate.trim()
      : formatRebatePct(tierPolicy.rebatePct);

  return {
    id: String(r.id ?? r.code ?? `ch-${Math.random().toString(36).slice(2, 8)}`),
    code: String(r.code ?? r.id ?? '-'),
    name: String(r.name ?? '未命名渠道'),
    tier,
    region,
    status,
    owner: ownerRaw,
    annualTarget,
    actualAmount,
    rebateRate,
    activeCustomers: Math.max(0, Math.round(toFiniteNumber(r.activeCustomers) ?? 0)),
    contractCount: Math.max(0, Math.round(toFiniteNumber(r.contractCount) ?? 0)),
    overdueFollowDays,
    lastFollowAt,
    brands,
    contactName: String(r.contactName ?? '').trim() || '待补充',
    contactPhone: String(r.contactPhone ?? '').trim(),
    creditLevel,
    followLogs,
    remoteCreditLimitWan,
  };
}

function resolveChannelCredit(ch: NormalizedChannelRecord) {
  const base = getChannelCreditProfile(ch);
  const creditLimitWan =
    typeof ch.remoteCreditLimitWan === 'number' &&
    Number.isFinite(ch.remoteCreditLimitWan) &&
    ch.remoteCreditLimitWan > 0
      ? ch.remoteCreditLimitWan
      : Number.isFinite(base.creditLimitWan)
      ? base.creditLimitWan
      : 0;
  const rawUsed = Math.round((ch.actualAmount || 0) * 0.14);
  const creditUsedWan = Math.min(Math.round(creditLimitWan * 0.85), Math.max(0, rawUsed));
  const availableWan = Math.max(0, creditLimitWan - creditUsedWan);
  const utilizationPct =
    creditLimitWan > 0 ? Math.min(100, Math.round((creditUsedWan / creditLimitWan) * 100)) : 0;
  return {
    ...base,
    creditLimitWan,
    creditUsedWan,
    availableWan,
    utilizationPct,
  };
}

function formatSafePhone(phone: string | undefined, canUnmask: boolean): string {
  const raw = (phone || '').trim();
  if (!raw) return '-';
  if (canUnmask) return raw;
  if (raw.includes('*')) return raw;
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
  }
  if (digits.length >= 7) {
    return `${digits.slice(0, 3)}****${digits.slice(-2)}`;
  }
  return maskPhone(raw, false);
}

const DEFAULT_TIER_META = {
  cls: 'bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200/90',
  icon: <BadgeCheck className="h-3 w-3 shrink-0" />,
};

const TIER_META: Record<
  ChannelPartnerRecord['tier'],
  { cls: string; icon: React.ReactNode }
> = {
  金牌总代: {
    cls: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80',
    icon: <Crown className="h-3 w-3 shrink-0" />,
  },
  核心银牌: {
    cls: 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]',
    icon: <Award className="h-3 w-3 shrink-0" />,
  },
  认证伙伴: DEFAULT_TIER_META,
};

const DEFAULT_STATUS_META = {
  label: '正常合作',
  cls: 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80',
  icon: <CheckCircle2 className="h-3 w-3 shrink-0" />,
};

const STATUS_META: Record<
  ChannelPartnerRecord['status'],
  { label: string; cls: string; icon: React.ReactNode }
> = {
  合作中: DEFAULT_STATUS_META,
  预警跟进: {
    label: '预警跟进',
    cls: 'bg-rose-50 text-[#BE123C] ring-1 ring-inset ring-rose-200/80',
    icon: <AlertTriangle className="h-3 w-3 shrink-0" />,
  },
  准入审核: {
    label: '准入审核',
    cls: 'bg-amber-50 text-[#B45309] ring-1 ring-inset ring-amber-200/80',
    icon: <Clock3 className="h-3 w-3 shrink-0" />,
  },
  已冻结: {
    label: '暂停合作',
    cls: 'bg-[#F1F5F9] text-slate-600 ring-1 ring-inset ring-slate-200/90',
    icon: <Ban className="h-3 w-3 shrink-0" />,
  },
};

const ChannelTierBadge: React.FC<{ tier?: string }> = ({ tier }) => {
  const normalized = normalizeChannelTier(tier);
  const meta = TIER_META[normalized] ?? DEFAULT_TIER_META;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${meta.cls}`}
    >
      {meta.icon}
      <span>{normalized}</span>
    </span>
  );
};

const ChannelStatusBadge: React.FC<{ status?: string }> = ({ status }) => {
  const normalized = normalizeChannelStatus(status);
  const meta = STATUS_META[normalized] ?? DEFAULT_STATUS_META;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11.5px] font-medium leading-tight ${meta.cls}`}
    >
      {meta.icon}
      <span>{meta.label}</span>
    </span>
  );
};

export const ChannelManagePage: React.FC<ChannelManagePageProps> = ({ mode = 'archive' }) => {
  const { isMobile } = useViewport();
  const {
    user,
    channels,
    addChannel,
    handoverChannels,
    addChannelFollowUp,
    hasPermission,
    pushToast,
  } = useOAStore();

  const canManage = hasPermission('channel:manage');
  const canUnmaskPhone = hasPermission('field:unmaskPhone');
  const canExport = hasPermission('data:export');

  const [activeMode, setActiveMode] = useState<'archive' | 'operation'>(mode);
  const [tierTab, setTierTab] = useState<'全部' | ChannelPartnerRecord['tier']>('全部');
  const [regionFilter, setRegionFilter] = useState('全部大区');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const debouncedKw = useDebouncedValue(keyword, 180);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [remoteChannels, setRemoteChannels] = useState<NormalizedChannelRecord[] | null>(null);
  const [allRemoteChannels, setAllRemoteChannels] = useState<NormalizedChannelRecord[] | null>(null);
  const [loadingChannels, setLoadingChannels] = useState(API_MODE === 'remote');
  const [reloadSeq, setReloadSeq] = useState(0);
  const [submittingFollow, setSubmittingFollow] = useState(false);
  const [submittingHandover, setSubmittingHandover] = useState(false);
  const [submittingCreate, setSubmittingCreate] = useState(false);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<
    'overview' | 'performance' | 'brands' | 'follows' | 'contracts' | 'handover' | 'credit'
  >('overview');
  const drawerTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [followText, setFollowText] = useState('');
  const mobileActiveFilterCount =
    (regionFilter !== '全部大区' ? 1 : 0) + (onlyOverdue ? 1 : 0);

  useEffect(() => {
    if (!detailId) return;
    const node = drawerTabRefs.current[detailTab];
    node?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [detailTab, detailId]);

  const [handoverOpen, setHandoverOpen] = useState(false);
  const [targetOwner, setTargetOwner] = useState('陈志远');
  const [handoverReason, setHandoverReason] = useState('区域调岗');

  const [createOpen, setCreateOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftTier, setDraftTier] = useState<ChannelPartnerRecord['tier']>('核心银牌');
  const [draftRegion, setDraftRegion] = useState<ChannelPartnerRecord['region']>('华南大区');
  const [draftOwner, setDraftOwner] = useState('陈志远');
  const [draftCreditLevel, setDraftCreditLevel] = useState<ChannelPartnerRecord['creditLevel']>('AA');
  const [draftBrands, setDraftBrands] = useState<string[]>(['华为', '深信服']);
  const [draftTarget, setDraftTarget] = useState('800');
  const [draftContact, setDraftContact] = useState('');
  const [draftPhone, setDraftPhone] = useState('');

  useEffect(() => {
    setActiveMode(mode);
    setSelectedIds([]);
  }, [mode]);

  const { staff: activeEmployees } = useStaffDirectory(true);
  const [crmPolicy, setCrmPolicy] = useState<ChannelCrmPolicy>(() => {
    if (API_MODE !== 'remote') {
      try {
        const saved = localStorage.getItem(CRM_RULE_STORAGE_KEY);
        if (saved) return parseChannelCrmPolicy(JSON.parse(saved));
      } catch {
        // ignore storage parse error
      }
    }
    return DEFAULT_CHANNEL_CRM_POLICY;
  });

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    void request<unknown>('/rules/public/crm', { method: 'GET', signal: ctrl.signal })
      .then((res) => {
        if (!ctrl.signal.aborted) setCrmPolicy(parseChannelCrmPolicy(res.data));
      })
      .catch(() => {
        // fallback to defaults cleanly
      });
    return () => ctrl.abort();
  }, []);

  const ownerNameLookup = useMemo(() => {
    const map: Record<string, string> = { ...OWNER_ID_NAME_MAP };
    for (const emp of activeEmployees) {
      map[emp.id] = emp.name;
      if (emp.username) map[`user:${emp.username}`] = emp.name;
    }
    return map;
  }, [activeEmployees]);

  const inactiveWarnDays = crmPolicy.channelInactiveWarnDays;

  const normalizedStoreChannels = useMemo(
    () => channels.map((c) => normalizeChannelRecord(c, crmPolicy, ownerNameLookup)),
    [channels, crmPolicy, ownerNameLookup]
  );
  const channelsRef = useRef(channels);
  channelsRef.current = channels;

  const sourceChannels = allRemoteChannels ?? remoteChannels ?? normalizedStoreChannels;
  const currentUserId = user?.id ?? '';

  // remote 模式下同步调用 GET /api/v1/channels，统一规范化后端字段并严防无限请求
  useEffect(() => {
    if (API_MODE !== 'remote') {
      setRemoteChannels(null);
      setAllRemoteChannels(null);
      setLoadingChannels(false);
      return;
    }
    const controller = new AbortController();
    setLoadingChannels(true);
    const isUnfiltered =
      tierTab === '全部' &&
      regionFilter === '全部大区' &&
      !onlyOverdue &&
      debouncedKw.trim() === '';

    void assetChannelApi
      .listChannels(
        {
          mode: activeMode,
          tier: tierTab,
          region: regionFilter,
          overdueOnly: onlyOverdue,
          keyword: debouncedKw,
        },
        channelsRef.current,
        controller.signal
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          const normalized = (Array.isArray(res.items) ? res.items : []).map((item) =>
            normalizeChannelRecord(item, crmPolicy, ownerNameLookup)
          );
          setRemoteChannels(normalized);
          if (isUnfiltered) {
            setAllRemoteChannels(normalized);
          }
        } else {
          setRemoteChannels(null);
          setAllRemoteChannels(null);
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setRemoteChannels(null);
        setAllRemoteChannels(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingChannels(false);
      });
    return () => controller.abort();
  }, [currentUserId, activeMode, tierTab, regionFilter, onlyOverdue, debouncedKw, reloadSeq, crmPolicy, ownerNameLookup]);

  const activeChannel = useMemo(
    () =>
      (remoteChannels ?? normalizedStoreChannels).find((c) => c.id === detailId) ||
      sourceChannels.find((c) => c.id === detailId) ||
      null,
    [remoteChannels, normalizedStoreChannels, sourceChannels, detailId]
  );

  const filtered = useMemo(() => {
    if (remoteChannels) {
      return activeMode === 'operation'
        ? remoteChannels.filter((c) => c.status !== '已冻结')
        : remoteChannels;
    }
    const kw = debouncedKw.trim().toLowerCase();
    return normalizedStoreChannels.filter((c) => {
      if (activeMode === 'operation' && c.status === '已冻结') return false;
      if (tierTab !== '全部' && c.tier !== tierTab) return false;
      if (regionFilter !== '全部大区' && c.region !== regionFilter) return false;
      if (onlyOverdue && c.overdueFollowDays <= inactiveWarnDays) return false;
      if (kw) {
        const hay = [
          c.name,
          c.code,
          c.owner,
          c.contactName,
          c.region,
          ...(c.brands || []).map(canonicalBrandName),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [
    remoteChannels,
    normalizedStoreChannels,
    activeMode,
    tierTab,
    regionFilter,
    onlyOverdue,
    debouncedKw,
  ]);

  const metrics = useMemo(() => {
    const totalTarget = sourceChannels.reduce((s, c) => s + (c.annualTarget || 0), 0);
    const totalActual = sourceChannels.reduce((s, c) => s + (c.actualAmount || 0), 0);
    const rate = totalTarget > 0 ? ((totalActual / totalTarget) * 100).toFixed(1) : '0.0';
    const overdueCount = sourceChannels.filter((c) => (c.overdueFollowDays || 0) > inactiveWarnDays).length;
    const totalCreditLimit = sourceChannels.reduce(
      (s, c) => s + resolveChannelCredit(c).creditLimitWan,
      0
    );
    const goldCount = sourceChannels.filter((c) => c.tier === '金牌总代').length;
    const estRebateWan = sourceChannels.reduce(
      (s, c) => s + (c.actualAmount || 0) * ((parseFloat(c.rebateRate) || 0) / 100),
      0
    );
    return {
      totalTarget,
      totalActual,
      rate,
      overdueCount,
      totalCreditLimit: Number(totalCreditLimit.toFixed(1)),
      goldCount,
      estRebateWan: Number(estRebateWan.toFixed(1)),
    };
  }, [sourceChannels]);

  const selectedChannels = useMemo(
    () => sourceChannels.filter((c) => selectedIds.includes(c.id)),
    [sourceChannels, selectedIds]
  );

  const toggleAllCurrent = () => {
    const currentIds = filtered.map((c) => c.id);
    const allSelected =
      currentIds.length > 0 && currentIds.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : currentIds);
  };

  const handleExport = () => {
    if (!canExport) {
      pushToast('当前账号暂不支持导出渠道数据，请联系管理员开通', 'warning');
      return;
    }
    exportSafeCsv(
      activeMode === 'operation' ? '渠道经营管理' : '渠道伙伴档案',
      [
        '编码',
        '渠道伙伴名称',
        '等级',
        '大区',
        '合作状态',
        '渠道经理',
        '资信等级',
        '授信额度(万)',
        '年目标(万)',
        '已完成(万)',
        '返点政策',
        '未访天数',
        '联系人',
        '联系电话',
      ],
      filtered.map((c) => {
        const credit = resolveChannelCredit(c);
        return [
          c.code,
          c.name,
          c.tier,
          c.region,
          STATUS_META[c.status]?.label ?? c.status,
          c.owner,
          c.creditLevel,
          credit.creditLimitWan,
          c.annualTarget,
          c.actualAmount,
          c.rebateRate,
          c.overdueFollowDays,
          c.contactName,
          formatSafePhone(c.contactPhone, canUnmaskPhone),
        ];
      })
    );
    pushToast(`已导出 ${filtered.length} 家渠道数据`, 'success');
  };

  const handleSubmitFollowUp = async () => {
    if (!activeChannel || !followText.trim() || submittingFollow) return;
    setSubmittingFollow(true);
    try {
      const content = followText.trim();
      const res = await assetChannelApi.addChannelFollowUp(activeChannel.id, {
        content,
        operator: user?.name || '当前用户',
      });
      addChannelFollowUp(activeChannel.id, content);
      if (API_MODE === 'remote') {
        const applyFollow = (list: NormalizedChannelRecord[] | null) =>
          list
            ? list.map((item) =>
                item.id === activeChannel.id
                  ? {
                      ...item,
                      overdueFollowDays: 0,
                      lastFollowAt: res.lastFollowAt || getTodayStr(),
                      status: item.status === '预警跟进' ? ('合作中' as const) : item.status,
                      followLogs: [res.log, ...(item.followLogs || [])],
                    }
                  : item
              )
            : list;
        setRemoteChannels(applyFollow);
        setAllRemoteChannels(applyFollow);
        setReloadSeq((n) => n + 1);
      }
      setFollowText('');
    } finally {
      setSubmittingFollow(false);
    }
  };

  const handleConfirmHandover = async () => {
    if (!selectedIds.length || !targetOwner || submittingHandover) return;
    setSubmittingHandover(true);
    try {
      await assetChannelApi.handoverChannels({
        channelIds: selectedIds,
        targetOwner,
        reason: handoverReason,
        operator: user?.name || '当前用户',
      });
      handoverChannels(selectedIds, targetOwner);
      if (API_MODE === 'remote') {
        setReloadSeq((n) => n + 1);
      }
      setSelectedIds([]);
      setHandoverOpen(false);
    } finally {
      setSubmittingHandover(false);
    }
  };

  const handleCreateChannel = async () => {
    if (submittingCreate) return;
    if (!draftName.trim()) {
      pushToast('请填写渠道企业名称', 'warning');
      return;
    }
    setSubmittingCreate(true);
    try {
      const tierPolicy = crmPolicy.byTier[draftTier];
      const rebateRate = formatRebatePct(tierPolicy.rebatePct);
      const brandsToUse = draftBrands.length ? draftBrands : ['华为', '深信服'];
      const payload = {
        name: draftName.trim(),
        tier: draftTier,
        region: draftRegion,
        status: '准入审核' as const,
        owner: draftOwner || activeEmployees[0]?.name || '陈志远',
        annualTarget: Math.max(100, Number(draftTarget) || tierPolicy.defaultTargetWan),
        actualAmount: 0,
        rebateRate,
        activeCustomers: 0,
        contractCount: 0,
        overdueFollowDays: 0,
        lastFollowAt: '',
        brands: brandsToUse,
        contactName: draftContact.trim() || '待补充',
        contactPhone: draftPhone.trim() || '13800000000',
        creditLevel: draftCreditLevel,
      };
      await assetChannelApi.createChannel(payload);
      addChannel(payload);
      if (API_MODE === 'remote') {
        setReloadSeq((n) => n + 1);
      }
      setDraftName('');
      setDraftContact('');
      setDraftPhone('');
      setCreateOpen(false);
    } finally {
      setSubmittingCreate(false);
    }
  };

  return (
    <PageShell>
      {/* 工具条：手机端紧凑双行零裁切 / 平板端均衡双行 / 1024px+ 单行全览 */}
      <FilterToolbar className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        {/* 手机端第一行：搜索 + 筛选 + 新增 */}
        <div className="flex items-center gap-1.5 md:hidden">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜渠道 / 编码 / 负责人"
            widthClass="w-full"
            className="min-w-0 flex-1 [&_input]:!h-9"
          />
          <button
            type="button"
            onClick={() => setMobileFilterOpen((v) => !v)}
            aria-label="筛选大区与预警"
            className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition ${
              mobileFilterOpen || mobileActiveFilterCount > 0
                ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                : 'border-[#D2DCE9] bg-white text-slate-600'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {mobileActiveFilterCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2356D8] px-1 text-[9.5px] font-bold tabular-nums text-white">
                {mobileActiveFilterCount}
              </span>
            )}
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="oa-btn-brand h-9 shrink-0 px-3 text-xs whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增</span>
            </button>
          )}
        </div>

        {/* 手机端第二行：紧凑双模 + 紧凑 4 档分层，375px/390px 100% 完整可见零裁切 */}
        <div className="flex items-center justify-between gap-1.5 md:hidden">
          <SegmentedTabs
            layoutId="channel-view-mode-mobile"
            value={activeMode}
            onChange={(v) => {
              setActiveMode(v as 'archive' | 'operation');
              setSelectedIds([]);
            }}
            className="!flex-nowrap shrink-0 [&>button]:!px-2"
            options={[
              { value: 'archive', label: '档案' },
              { value: 'operation', label: '经营' },
            ]}
          />
          <SegmentedTabs
            layoutId={`channel-tier-m-${activeMode}`}
            value={tierTab}
            onChange={(v) => setTierTab(v as '全部' | ChannelPartnerRecord['tier'])}
            className="min-w-0 flex-1 justify-between !flex-nowrap [&>button]:flex-1 [&>button]:!px-1"
            options={[
              { value: '全部', label: '全部' },
              { value: '金牌总代', label: '金牌' },
              { value: '核心银牌', label: '银牌' },
              { value: '认证伙伴', label: '认证' },
            ]}
          />
        </div>

        {/* 手机端折叠扩展筛选与导出 */}
        <AnimatePresence initial={false}>
          {mobileFilterOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden md:hidden"
            >
              <div className="space-y-2 border-t border-[#EDF2F7] pt-2.5">
                <div className="flex items-center gap-2">
                  <Select
                    value={regionFilter}
                    onChange={setRegionFilter}
                    size="small"
                    className="flex-1"
                    style={{ height: 34 }}
                    options={[
                      { value: '全部大区', label: '全部大区' },
                      { value: '华南大区', label: '华南大区' },
                      { value: '华东大区', label: '华东大区' },
                      { value: '华北大区', label: '华北大区' },
                      { value: '西南大区', label: '西南大区' },
                    ]}
                  />
                  <button
                    type="button"
                    onClick={() => setOnlyOverdue((v) => !v)}
                    className={`inline-flex h-[34px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                      onlyOverdue
                        ? 'border-rose-300 bg-rose-50 text-[#BE123C]'
                        : 'border-[#D2DCE9] bg-white text-slate-600'
                    }`}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>超{inactiveWarnDays}天未访</span>
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2">
                  {mobileActiveFilterCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setRegionFilter('全部大区');
                        setOnlyOverdue(false);
                      }}
                      className="text-xs font-medium text-[#2356D8]"
                    >
                      重置筛选
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={handleExport}
                    className={`oa-btn-ghost h-8 px-3 text-xs ${!canExport ? 'opacity-55' : ''}`}
                  >
                    <Download className="h-3.5 w-3.5" />
                    导出
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 平板与桌面端：左侧视图与分层（md 两行均衡，lg/xl 一行不折） */}
        <div className="hidden min-w-0 items-center gap-1.5 md:flex lg:gap-2">
          <SegmentedTabs
            layoutId="channel-view-mode"
            value={activeMode}
            onChange={(v) => {
              setActiveMode(v as 'archive' | 'operation');
              setSelectedIds([]);
            }}
            className="!flex-nowrap shrink-0 [&>button]:!px-2 xl:[&>button]:!px-2.5"
            options={[
              { value: 'archive', label: '渠道档案', icon: <Building2 className="hidden h-3.5 w-3.5 xl:inline" /> },
              { value: 'operation', label: '渠道经营', icon: <TrendingUp className="hidden h-3.5 w-3.5 xl:inline" /> },
            ]}
          />

          <span className="hidden h-4 w-px shrink-0 bg-[#DCE3EE] xl:inline-block" aria-hidden="true" />

          <SegmentedTabs
            layoutId={`channel-tier-${activeMode}`}
            value={tierTab}
            onChange={(v) => setTierTab(v as '全部' | ChannelPartnerRecord['tier'])}
            className="!flex-nowrap shrink-0 [&>button]:!px-2"
            options={[
              { value: '全部', label: '全部', count: sourceChannels.length },
              { value: '金牌总代', label: '金牌' },
              { value: '核心银牌', label: '银牌' },
              { value: '认证伙伴', label: '认证' },
            ]}
          />
        </div>

        {/* 平板第二行 / 桌面右侧：大区 + 搜索 + 批量交接 / 导出 / 新增 */}
        <div className="hidden items-center justify-between gap-1.5 md:flex lg:shrink-0 lg:justify-end lg:gap-2">
          <div className="flex items-center gap-1.5">
            <Select
              value={regionFilter}
              onChange={setRegionFilter}
              size="small"
              className="w-[96px] xl:w-[106px]"
              style={{ height: 32 }}
              options={[
                { value: '全部大区', label: '全部大区' },
                { value: '华南大区', label: '华南大区' },
                { value: '华东大区', label: '华东大区' },
                { value: '华北大区', label: '华北大区' },
                { value: '西南大区', label: '西南大区' },
              ]}
            />
            <SearchPillInput
              value={keyword}
              onChange={setKeyword}
              placeholder="搜渠道 / 负责人"
              widthClass="w-36 lg:w-32 xl:w-44"
            />
            {(metrics.overdueCount > 0 || onlyOverdue) && (
              <button
                type="button"
                onClick={() => setOnlyOverdue((v) => !v)}
                className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-semibold tabular-nums transition active:scale-[0.98] ${
                  onlyOverdue
                    ? 'border-[#DC2626] bg-[#DC2626] text-white'
                    : 'border-rose-200 bg-rose-50/75 text-[#BE123C] hover:bg-rose-100/75'
                }`}
                title={`仅查看超 ${inactiveWarnDays} 天未回访的沉睡预警渠道`}
              >
                <AlertTriangle className="h-3 w-3 shrink-0" />
                <span className="hidden xl:inline">超{inactiveWarnDays}天未访</span>
                <span>({metrics.overdueCount})</span>
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {selectedIds.length > 0 && canManage && (
              <button
                type="button"
                onClick={() => setHandoverOpen(true)}
                className="oa-btn-ghost h-8 px-2.5 text-xs whitespace-nowrap"
              >
                <ArrowRightLeft className="h-3.5 w-3.5 text-[#0E7490]" />
                <span className="tabular-nums">交接 ({selectedIds.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExport}
              className={`oa-btn-ghost h-8 px-2.5 text-xs whitespace-nowrap ${!canExport ? 'opacity-55' : ''}`}
            >
              <Download className="h-3.5 w-3.5" />
              导出
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="oa-btn-brand h-8 px-2.5 text-xs whitespace-nowrap xl:px-3"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">新增渠道</span>
                <span className="xl:hidden">新增</span>
              </button>
            )}
          </div>
        </div>
      </FilterToolbar>

      {/* 随双视图自适应的指标带（手机紧凑 2 列，平板与桌面 4 列一行） */}
      {activeMode === 'archive' ? (
        <MetricBand
          cols={4}
          className="!px-3 sm:!px-4 lg:!px-6 [&>div>div]:!grid-cols-2 md:[&>div>div]:!grid-cols-4 [&>div>div>*]:min-w-0 max-md:[&>div>div>div]:!px-3 max-md:[&>div>div>div]:!py-2.5 md:max-lg:[&>div>div>div]:!px-3 md:max-lg:[&>div>div>div]:!py-2.5"
        >
          <MetricTile
            label="签约渠道伙伴"
            value={sourceChannels.length}
            unit="家"
            subLabel="覆盖 4 大区"
            tone="brand"
            icon={<Building2 className="h-3.5 w-3.5" />}
            onClick={() => setOnlyOverdue(false)}
          />
          <MetricTile
            label="渠道总授信额度"
            value={`¥${metrics.totalCreditLimit.toLocaleString('zh-CN')}`}
            unit="万"
            subLabel="综合授信池"
            tone="brand"
            icon={<CreditCard className="h-3.5 w-3.5" />}
          />
          <MetricTile
            label="金牌总代"
            value={metrics.goldCount}
            unit="家"
            subLabel={`占总伙伴 ${sourceChannels.length ? Math.round((metrics.goldCount / sourceChannels.length) * 100) : 0}%`}
            tone="amber"
            active={tierTab === '金牌总代'}
            icon={<Crown className="h-3.5 w-3.5" />}
            onClick={() => setTierTab((prev) => (prev === '金牌总代' ? '全部' : '金牌总代'))}
          />
          <MetricTile
            label={`超${inactiveWarnDays}天未访预警`}
            value={metrics.overdueCount}
            unit="家"
            subLabel={onlyOverdue ? '已筛超期项' : metrics.overdueCount > 0 ? `超${inactiveWarnDays}天未跟进` : '跟进正常'}
            tone="rose"
            highlight={metrics.overdueCount > 0}
            active={onlyOverdue}
            icon={<AlertTriangle className="h-3.5 w-3.5" />}
            onClick={() => setOnlyOverdue((v) => !v)}
          />
        </MetricBand>
      ) : (
        <MetricBand
          cols={4}
          className="!px-3 sm:!px-4 lg:!px-6 [&>div>div]:!grid-cols-2 md:[&>div>div]:!grid-cols-4 [&>div>div>*]:min-w-0 max-md:[&>div>div>div]:!px-3 max-md:[&>div>div>div]:!py-2.5 md:max-lg:[&>div>div>div]:!px-3 md:max-lg:[&>div>div>div]:!py-2.5"
        >
          <MetricTile
            label="渠道累计签约额"
            value={`¥${metrics.totalActual.toLocaleString('zh-CN')}`}
            unit="万"
            subLabel={`共 ${sourceChannels.length} 家伙伴`}
            tone="emerald"
            icon={<TrendingUp className="h-3.5 w-3.5" />}
          />
          <MetricTile
            label="年度渠道达成率"
            value={`${metrics.rate}%`}
            subLabel={`目标 ¥${metrics.totalTarget.toLocaleString('zh-CN')}万`}
            progress={Math.min(100, Math.round(Number(metrics.rate)))}
            tone="emerald"
            icon={<Award className="h-3.5 w-3.5" />}
          />
          <MetricTile
            label="预估年度返点"
            value={`¥${metrics.estRebateWan.toLocaleString('zh-CN')}`}
            unit="万"
            subLabel="按阶梯返点计"
            tone="brand"
            icon={<CreditCard className="h-3.5 w-3.5" />}
          />
          <MetricTile
            label={`超${inactiveWarnDays}天未访预警`}
            value={metrics.overdueCount}
            unit="家"
            subLabel={onlyOverdue ? '已筛超期项' : metrics.overdueCount > 0 ? `超${inactiveWarnDays}天未跟进` : '跟进正常'}
            tone="rose"
            highlight={metrics.overdueCount > 0}
            active={onlyOverdue}
            icon={<AlertTriangle className="h-3.5 w-3.5" />}
            onClick={() => setOnlyOverdue((v) => !v)}
          />
        </MetricBand>
      )}

      {/* 双视图统一数据列表（手机端商业卡片流 + 平板列分层 + 桌面完整宽表） */}
      <DataTableCard className="!mx-3 sm:!mx-4 lg:!mx-6">
        {/* 手机端批量勾选上下文操作条 */}
        {isMobile && selectedIds.length > 0 && canManage && (
          <div className="flex items-center justify-between gap-2 border-b border-[#C7D8FE] bg-[#EEF3FF] px-3.5 py-2 text-xs">
            <span className="font-semibold tabular-nums text-[#1D46B8]">
              已选 {selectedIds.length} 家渠道
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs font-medium text-slate-500"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => setHandoverOpen(true)}
                className="oa-btn-transfer h-8 px-3 text-xs"
              >
                <DuoPaperJetIcon className="h-3.5 w-3.5" />
                批量交接
              </button>
            </div>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeMode}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
          >
            {/* 手机端（<768px）：单层白卡商业列表 */}
            <div className="divide-y divide-[#EDF2F7] md:hidden">
              {filtered.length === 0 ? (
                API_MODE === 'remote' && remoteChannels === null && loadingChannels ? (
                  <div className="divide-y divide-[#EDF2F7]" aria-busy="true">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="space-y-2.5 px-3.5 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 space-y-1.5">
                            <span className="oa-skeleton block h-4 w-3/5 rounded" />
                            <span className="oa-skeleton block h-3 w-2/5 rounded" />
                          </div>
                          <span className="oa-skeleton h-5 w-14 rounded-full" />
                        </div>
                        <span className="oa-skeleton block h-14 w-full rounded-lg" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-12 text-center text-xs text-slate-400">
                    <span>当前条件下暂无渠道伙伴记录</span>
                    <button
                      type="button"
                      onClick={() => {
                        setTierTab('全部');
                        setRegionFilter('全部大区');
                        setOnlyOverdue(false);
                        setKeyword('');
                      }}
                      className="oa-btn-subtle h-8 px-3 text-xs active:scale-[0.98]"
                    >
                      重置筛选条件
                    </button>
                  </div>
                )
              ) : (
                filtered.map((ch) => {
                  const rawPct = Math.round(
                    ((ch.actualAmount || 0) / Math.max(1, ch.annualTarget || 1)) * 100
                  );
                  const pct = Math.min(100, rawPct);
                  const credit = resolveChannelCredit(ch);
                  const overdueHigh = (ch.overdueFollowDays || 0) >= 30;
                  const overdueMed = (ch.overdueFollowDays || 0) > inactiveWarnDays && !overdueHigh;
                  const estRebate = (
                    (ch.actualAmount || 0) *
                    ((parseFloat(ch.rebateRate) || 0) / 100)
                  ).toFixed(1);
                  const isSelected = selectedIds.includes(ch.id);

                  return (
                    <div
                      key={ch.id}
                      onClick={() => {
                        setDetailId(ch.id);
                        setDetailTab('overview');
                      }}
                      className={`cursor-pointer px-3.5 py-3 text-xs transition-colors active:bg-[#F5F8FF] ${
                        isSelected
                          ? 'bg-[#EEF3FF]/60'
                          : overdueHigh
                          ? 'bg-rose-50/30 shadow-[inset_3px_0_0_#DC2626]'
                          : 'bg-white'
                      }`}
                    >
                      {/* 顶行：勾选 + 渠道名 + 资信评级 + 合作状态 */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          {canManage && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) =>
                                setSelectedIds((prev) =>
                                  e.target.checked
                                    ? [...prev, ch.id]
                                    : prev.filter((id) => id !== ch.id)
                                )
                              }
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#CBD5E1]"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[13.5px] font-bold text-slate-900">
                                {ch.name}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/70">
                                <ShieldCheck className="h-2.5 w-2.5" />
                                {ch.creditLevel}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                              <ChannelTierBadge tier={ch.tier} />
                              <span>{ch.region}</span>
                              <span className="font-mono text-[10.5px] text-slate-400">
                                {ch.code}
                              </span>
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0">
                          <ChannelStatusBadge status={ch.status} />
                        </div>
                      </div>

                      {/* 授权原厂品牌（统一规范名如 IP-guard） */}
                      {(ch.brands || []).length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {(ch.brands || []).map((b) => {
                            const canon = canonicalBrandName(b);
                            return (
                              <VendorLogo
                                key={canon}
                                brand={canon}
                                size="xs"
                                variant="pill"
                                className="!px-2 !py-0.5 !text-[10px] !font-medium"
                              />
                            );
                          })}
                        </div>
                      )}

                      {/* 核心指标微条（无重复百分比，纯蓝铂克制色阶） */}
                      <div className="mt-2.5 space-y-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 tabular-nums">
                        {activeMode === 'archive' ? (
                          <>
                            <div className="grid grid-cols-3 gap-1.5">
                              <div className="min-w-0">
                                <div className="text-[10px] text-slate-400">授信额度</div>
                                <div className="mt-0.5 truncate font-bold text-slate-900">
                                  ¥{credit.creditLimitWan.toLocaleString('zh-CN')}万
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="text-[10px] text-slate-400">履约规模</div>
                                <div className="mt-0.5 truncate font-semibold text-slate-800">
                                  {ch.contractCount}单 · {ch.activeCustomers}客
                                </div>
                              </div>
                              <div className="min-w-0 text-right">
                                <div className="text-[10px] text-slate-400">未访预警</div>
                                <div
                                  className={`mt-0.5 font-semibold ${
                                    overdueHigh
                                      ? 'text-[#DC2626]'
                                      : overdueMed
                                      ? 'text-[#B45309]'
                                      : 'text-[#0F8A5F]'
                                  }`}
                                >
                                  {ch.overdueFollowDays} 天
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="shrink-0 text-[10.5px] text-slate-400">
                                额度占用 ({credit.termDays}天账期)
                              </span>
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E8EEF5]">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    credit.utilizationPct >= 80 ? 'bg-[#D97706]' : 'bg-[#2356D8]'
                                  }`}
                                  style={{ width: `${credit.utilizationPct}%` }}
                                />
                              </div>
                              <span className="shrink-0 text-[10.5px] font-semibold text-slate-700">
                                {credit.utilizationPct}%
                              </span>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="grid grid-cols-3 gap-1.5">
                              <div className="min-w-0">
                                <div className="text-[10px] text-slate-400">实际签约</div>
                                <div className="mt-0.5 truncate font-bold text-[#1D46B8]">
                                  ¥{(ch.actualAmount || 0).toLocaleString('zh-CN')}万
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="text-[10px] text-slate-400">阶梯返点</div>
                                <div className="mt-0.5 truncate font-semibold text-[#0F8A5F]">
                                  {ch.rebateRate} · ¥{estRebate}万
                                </div>
                              </div>
                              <div className="min-w-0 text-right">
                                <div className="text-[10px] text-slate-400">未访预警</div>
                                <div
                                  className={`mt-0.5 font-semibold ${
                                    overdueHigh
                                      ? 'text-[#DC2626]'
                                      : overdueMed
                                      ? 'text-[#B45309]'
                                      : 'text-[#0F8A5F]'
                                  }`}
                                >
                                  {ch.overdueFollowDays} 天
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="shrink-0 text-[10.5px] text-slate-400">
                                目标 {(ch.annualTarget || 0).toLocaleString('zh-CN')}万
                              </span>
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E8EEF5]">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    rawPct >= 100
                                      ? 'bg-[#0F8A5F]'
                                      : rawPct < 65
                                      ? 'bg-[#D97706]'
                                      : 'bg-[#2356D8]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span
                                className={`shrink-0 text-[10.5px] font-bold ${
                                  rawPct >= 100
                                    ? 'text-[#0F8A5F]'
                                    : rawPct < 65
                                    ? 'text-[#B45309]'
                                    : 'text-[#1D46B8]'
                                }`}
                              >
                                {rawPct}%
                              </span>
                            </div>
                          </>
                        )}
                      </div>

                      {/* 底行：负责人与联系人 + 写跟进快捷键 */}
                      <div
                        className="mt-2.5 flex items-center justify-between gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <AvatarChip name={ch.owner} showName size="sm" />
                          <span className="truncate text-[11px] text-slate-400">
                            · {ch.contactName} ({formatSafePhone(ch.contactPhone, canUnmaskPhone)})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDetailId(ch.id);
                            setDetailTab('follows');
                          }}
                          className="inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-3 text-[11.5px] font-semibold text-[#1D46B8] active:bg-[#DCE7FF]"
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" />
                          写跟进
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* 平板与桌面端（>=768px）：全端精准列分层，768/1024/1440 零裁切、数字永不折断 */}
            <div className="hidden overflow-x-auto md:block">
              <table className="oa-table w-full text-xs">
                <thead>
                  <tr>
                    <th className="w-8 py-2.5 pl-3.5 pr-1 xl:w-9 xl:pl-4 xl:pr-1.5">
                      <input
                        type="checkbox"
                        checked={
                          filtered.length > 0 &&
                          filtered.every((c) => selectedIds.includes(c.id))
                        }
                        onChange={toggleAllCurrent}
                      />
                    </th>
                    <th className="hidden whitespace-nowrap px-2.5 py-2.5 2xl:table-cell">编码</th>
                    <th className="whitespace-nowrap px-2 py-2.5 xl:px-2.5">渠道伙伴与授权品牌</th>
                    <th className="whitespace-nowrap px-2 py-2.5 xl:px-2.5">分层 / 大区</th>
                    <th className="whitespace-nowrap px-2 py-2.5 xl:px-2.5">状态</th>
                    <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell xl:px-2.5">渠道经理</th>
                    {activeMode === 'archive' ? (
                      <>
                        <th className="w-36 whitespace-nowrap px-2 py-2.5 xl:w-40 xl:px-2.5">授信额度</th>
                        <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell xl:px-2.5">履约规模</th>
                      </>
                    ) : (
                      <>
                        <th className="w-40 whitespace-nowrap px-2 py-2.5 xl:w-44 xl:px-2.5">年度业绩达成</th>
                        <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell xl:px-2.5">返点 / 授信</th>
                      </>
                    )}
                    <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">未访预警</th>
                    <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">主要联系人</th>
                    <th className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right xl:pr-5">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    API_MODE === 'remote' && remoteChannels === null && loadingChannels ? (
                      <TableSkeletonRows cols={11} rows={6} />
                    ) : (
                      <TableEmptyState
                        colSpan={11}
                        title="当前条件下暂无渠道伙伴记录"
                        onReset={() => {
                          setTierTab('全部');
                          setRegionFilter('全部大区');
                          setOnlyOverdue(false);
                          setKeyword('');
                        }}
                      />
                    )
                  ) : (
                    filtered.map((ch) => {
                      const rawPct = Math.round(
                        ((ch.actualAmount || 0) / Math.max(1, ch.annualTarget || 1)) * 100
                      );
                      const pct = Math.min(100, rawPct);
                      const credit = resolveChannelCredit(ch);
                      const overdueHigh = (ch.overdueFollowDays || 0) >= 30;
                      const overdueMed = (ch.overdueFollowDays || 0) > inactiveWarnDays && !overdueHigh;
                      const estRebate = (
                        (ch.actualAmount || 0) *
                        ((parseFloat(ch.rebateRate) || 0) / 100)
                      ).toFixed(1);

                      return (
                        <tr
                          key={ch.id}
                          onClick={() => {
                            setDetailId(ch.id);
                            setDetailTab('overview');
                          }}
                          className={`group cursor-pointer ${
                            selectedIds.includes(ch.id)
                              ? 'oa-row-selected'
                              : overdueHigh
                              ? 'oa-row-danger'
                              : 'oa-row'
                          }`}
                        >
                          <td
                            className="py-3 pl-3.5 pr-1 xl:pl-4 xl:pr-1.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(ch.id)}
                              onChange={(e) =>
                                setSelectedIds((prev) =>
                                  e.target.checked
                                    ? [...prev, ch.id]
                                    : prev.filter((id) => id !== ch.id)
                                )
                              }
                            />
                          </td>
                          <td className="hidden whitespace-nowrap px-2.5 py-3 2xl:table-cell">
                            <CodeChip value={ch.code} />
                          </td>
                          <td className="max-w-[230px] px-2 py-3 font-semibold text-slate-900 xl:max-w-[250px] xl:px-2.5">
                            <div className="flex items-center gap-1.5 text-slate-900 group-hover:text-[#2356D8]">
                              <span className="truncate" title={ch.name}>
                                {ch.name}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/70">
                                <ShieldCheck className="h-2.5 w-2.5" />
                                {ch.creditLevel}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1">
                              <span className="mr-0.5 font-mono text-[10px] font-normal text-slate-400 2xl:hidden">
                                {ch.code}
                              </span>
                              {(ch.brands || []).map((b) => {
                                const canon = canonicalBrandName(b);
                                return (
                                  <VendorLogo
                                    key={canon}
                                    brand={canon}
                                    size="xs"
                                    variant="pill"
                                    className="!px-1.5 !py-0.5 !text-[10px] !font-medium"
                                  />
                                );
                              })}
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-3 xl:px-2.5">
                            <ChannelTierBadge tier={ch.tier} />
                            <div className="mt-1 text-[11px] text-slate-400">{ch.region}</div>
                          </td>
                          <td className="whitespace-nowrap px-2 py-3 xl:px-2.5">
                            <ChannelStatusBadge status={ch.status} />
                            <div className="mt-1 text-[10.5px] tabular-nums text-slate-400 xl:hidden">
                              未访 {ch.overdueFollowDays} 天
                            </div>
                          </td>
                          <td className="hidden whitespace-nowrap px-2 py-3 xl:table-cell xl:px-2.5">
                            <AvatarChip name={ch.owner} showName size="sm" />
                          </td>

                          {activeMode === 'archive' ? (
                            <>
                              <td className="whitespace-nowrap px-2 py-3 tabular-nums xl:px-2.5">
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="font-bold text-slate-900">
                                    ¥{credit.creditLimitWan.toLocaleString('zh-CN')}万
                                  </span>
                                  <span className="text-slate-400">{credit.termDays}天账期</span>
                                </div>
                                <div className="mt-1.5 flex items-center gap-2">
                                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E8EEF5]">
                                    <div
                                      className={`h-full rounded-full ${
                                        credit.utilizationPct >= 80
                                          ? 'bg-[#D97706]'
                                          : 'bg-[#2356D8]'
                                      }`}
                                      style={{ width: `${credit.utilizationPct}%` }}
                                    />
                                  </div>
                                  <span className="shrink-0 text-[11px] font-semibold text-slate-600">
                                    {credit.utilizationPct}%
                                  </span>
                                </div>
                              </td>
                              <td className="hidden whitespace-nowrap px-2 py-3 tabular-nums xl:table-cell xl:px-2.5">
                                <div className="font-semibold text-slate-800">
                                  {ch.contractCount} 份合同
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {ch.activeCustomers} 家客户
                                </div>
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="whitespace-nowrap px-2 py-3 tabular-nums xl:px-2.5">
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="whitespace-nowrap font-bold text-slate-900">
                                    ¥{(ch.actualAmount || 0).toLocaleString('zh-CN')}万
                                  </span>
                                  <span className="whitespace-nowrap text-slate-400">
                                    目标 {(ch.annualTarget || 0).toLocaleString('zh-CN')}万
                                  </span>
                                </div>
                                <div className="mt-1.5 flex items-center gap-2">
                                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E8EEF5]">
                                    <div
                                      className={`h-full rounded-full ${
                                        rawPct >= 100
                                          ? 'bg-[#0F8A5F]'
                                          : rawPct < 65
                                          ? 'bg-[#D97706]'
                                          : 'bg-[#2356D8]'
                                      }`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span
                                    className={`shrink-0 text-[11px] font-semibold ${
                                      rawPct >= 100
                                        ? 'text-[#0F8A5F]'
                                        : rawPct < 65
                                        ? 'text-[#B45309]'
                                        : 'text-slate-700'
                                    }`}
                                  >
                                    {rawPct}%
                                  </span>
                                </div>
                              </td>
                              <td className="hidden whitespace-nowrap px-2 py-3 tabular-nums xl:table-cell xl:px-2.5">
                                <div className="font-semibold text-[#0F8A5F]">
                                  {ch.rebateRate}{' '}
                                  <span className="font-normal text-slate-400">
                                    (¥{estRebate}万)
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  授信 ¥{credit.creditLimitWan.toLocaleString('zh-CN')}万
                                </div>
                              </td>
                            </>
                          )}

                          <td className="hidden whitespace-nowrap px-2 py-3 tabular-nums xl:table-cell">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                                overdueHigh
                                  ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                                  : overdueMed
                                  ? 'bg-amber-50 text-[#B45309] ring-amber-200'
                                  : 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                              }`}
                            >
                              {(overdueHigh || overdueMed) && (
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                              )}
                              <span>
                                {overdueHigh
                                  ? `沉睡 ${ch.overdueFollowDays} 天`
                                  : overdueMed
                                  ? `待访 ${ch.overdueFollowDays} 天`
                                  : `${ch.overdueFollowDays} 天`}
                              </span>
                            </span>
                            <div className="mt-0.5 text-[10.5px] text-slate-400">
                              {ch.lastFollowAt || '-'}
                            </div>
                          </td>

                          <td className="hidden whitespace-nowrap px-2 py-3 xl:table-cell">
                            <div className="font-medium text-slate-700">{ch.contactName}</div>
                            <div className="flex items-center gap-1 font-mono text-[11px] text-slate-400">
                              <span>{formatSafePhone(ch.contactPhone, canUnmaskPhone)}</span>
                              {!canUnmaskPhone && ch.contactPhone && (
                                <Lock className="h-2.5 w-2.5 shrink-0 text-slate-300" />
                              )}
                            </div>
                          </td>

                          <td
                            className="whitespace-nowrap py-3 pl-2 pr-4 text-right xl:pr-5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setDetailId(ch.id);
                                setDetailTab('follows');
                              }}
                              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FF]"
                            >
                              <span>写跟进</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </motion.div>
        </AnimatePresence>
        <TableFooter
          total={sourceChannels.length}
          filteredTotal={filtered.length}
          selectedCount={selectedIds.length}
          summaryMetrics={
            activeMode === 'archive'
              ? [
                  {
                    label: '总授信额度',
                    value: `¥${metrics.totalCreditLimit.toLocaleString('zh-CN')}万`,
                    tone: 'brand',
                  },
                  { label: '累计签约', value: `¥${metrics.totalActual.toLocaleString('zh-CN')}万`, tone: 'emerald' },
                ]
              : [
                  {
                    label: '累计签约',
                    value: `¥${metrics.totalActual.toLocaleString('zh-CN')}万`,
                    tone: 'brand',
                  },
                  { label: '综合达成率', value: `${metrics.rate}%`, tone: 'emerald' },
                ]
          }
        />
      </DataTableCard>

      {/* 7 页签渠道详情抽屉 */}
      <Drawer
        open={Boolean(activeChannel)}
        onClose={() => setDetailId(null)}
        title={activeChannel?.name || ''}
        subtitle={
          activeChannel
            ? `${activeChannel.code} · ${activeChannel.region} · 资信 ${activeChannel.creditLevel}`
            : ''
        }
        badge={
          activeChannel ? (
            <div className="flex items-center gap-1.5">
              <ChannelTierBadge tier={activeChannel.tier} />
              <ChannelStatusBadge status={activeChannel.status} />
            </div>
          ) : undefined
        }
        tone={activeChannel && activeChannel.overdueFollowDays > inactiveWarnDays ? 'rose' : 'brand'}
        widthClass="max-w-3xl"
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
      >
        {activeChannel &&
          (() => {
            const chRate = Math.round(
              ((activeChannel.actualAmount || 0) / Math.max(1, activeChannel.annualTarget || 1)) *
                100
            );
            const credit = resolveChannelCredit(activeChannel);
            const safeLogs = activeChannel.followLogs || [];
            const safeBrands = activeChannel.brands || [];
            const handoverLogs = safeLogs.filter((l) => l.content.includes('交接'));
            return (
              <div className="space-y-3.5 text-xs">
                {/* 顶部指标速览（扁平无嵌套：圆环 + 3 列极细分割指标条，彻底消除空洞与盒套盒） */}
                <DrawerSection>
                  <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center">
                    <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                      <RingGauge
                        value={chRate}
                        size={60}
                        strokeWidth={6}
                        color={chRate >= 100 ? '#0F8A5F' : '#2356D8'}
                        subLabel="达成"
                      />
                      <div>
                        <div className="text-[11px] text-slate-400">累计签约 / 目标</div>
                        <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900">
                          ¥{activeChannel.actualAmount}万{' '}
                          <span className="text-xs font-normal text-slate-400">
                            / {activeChannel.annualTarget}万
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="grid flex-1 grid-cols-3 divide-x divide-[#EDF2F7] border-t border-[#EDF2F7] pt-3 sm:border-t-0 sm:pt-0">
                      <div className="min-w-0 px-2 first:pl-0">
                        <div className="text-[11px] text-slate-400">授信额度</div>
                        <div className="mt-1 truncate text-sm font-bold tabular-nums text-[#2356D8]">
                          ¥{credit.creditLimitWan}万
                        </div>
                      </div>
                      <div className="min-w-0 px-3">
                        <div className="text-[11px] text-slate-400">阶梯返点</div>
                        <div className="mt-1 truncate text-sm font-bold tabular-nums text-[#0F8A5F]">
                          {activeChannel.rebateRate}
                        </div>
                      </div>
                      <div className="min-w-0 pl-3">
                        <div className="text-[11px] text-slate-400">未访天数</div>
                        <div
                          className={`mt-1 truncate text-sm font-bold tabular-nums ${
                            activeChannel.overdueFollowDays > inactiveWarnDays
                              ? 'text-[#DC2626]'
                              : 'text-slate-900'
                          }`}
                        >
                          {activeChannel.overdueFollowDays} 天
                        </div>
                      </div>
                    </div>
                  </div>
                </DrawerSection>

                {/* 7 页签单行丝滑横滑并居中聚焦（带右侧柔光滑动提示） */}
                <div className="relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="flex flex-nowrap items-center gap-1 overflow-x-auto p-1 pr-6 no-scrollbar scroll-smooth md:pr-1">
                    {(
                      [
                        { value: 'overview', label: '基础档案' },
                        { value: 'performance', label: '业绩返点' },
                        { value: 'brands', label: '授权品牌', count: safeBrands.length },
                        { value: 'follows', label: '跟进时间轴', count: safeLogs.length },
                        { value: 'contracts', label: '关联履约', count: activeChannel.contractCount },
                        { value: 'handover', label: '工作交接' },
                        { value: 'credit', label: '资质信用' },
                      ] as const
                    ).map((tab) => {
                      const active = detailTab === tab.value;
                      return (
                        <button
                          key={tab.value}
                          ref={(el) => {
                            drawerTabRefs.current[tab.value] = el;
                          }}
                          type="button"
                          onClick={() => setDetailTab(tab.value)}
                          className={`relative inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11.5px] transition sm:min-h-[30px] sm:gap-1.5 sm:px-2.5 sm:text-xs ${
                            active
                              ? 'font-semibold text-white'
                              : 'font-medium text-slate-600 hover:bg-[#F3F6FA] hover:text-slate-900'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="channel-drawer-tabs"
                              transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                              className="absolute inset-0 rounded-lg bg-[#2356D8] shadow-xs"
                            />
                          )}
                          <span className="relative z-10">{tab.label}</span>
                          {'count' in tab && tab.count !== undefined && (
                            <span
                              className={`relative z-10 rounded-full px-1.5 py-[1px] text-[10px] leading-tight tabular-nums ${
                                active ? 'bg-white/20 text-white' : 'bg-slate-200/75 text-slate-500'
                              }`}
                            >
                              {tab.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 right-0 top-0 w-7 bg-gradient-to-l from-white via-white/80 to-transparent md:hidden"
                  />
                </div>

                <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={detailTab}
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                >
                {detailTab === 'overview' && (
                  <DrawerSection
                    title="渠道基础档案"
                    icon={<Building2 className="h-3.5 w-3.5" />}
                    tone="brand"
                  >
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">渠道编码</div>
                        <div className="mt-1">
                          <CodeChip value={activeChannel.code} />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">分层等级</div>
                        <div className="mt-1">
                          <ChannelTierBadge tier={activeChannel.tier} />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">归属大区</div>
                        <div className="mt-1 font-semibold text-slate-900">
                          {activeChannel.region}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">渠道经理</div>
                        <div className="mt-1">
                          <AvatarChip name={activeChannel.owner} showName size="sm" />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">主要联系人</div>
                        <div className="mt-1 font-semibold text-slate-900">
                          {activeChannel.contactName}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">联系电话</div>
                        <div className="mt-1 inline-flex flex-wrap items-center gap-1.5 font-mono font-semibold text-slate-900">
                          <span>
                            {formatSafePhone(activeChannel.contactPhone, canUnmaskPhone)}
                          </span>
                          {!canUnmaskPhone && activeChannel.contactPhone && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[10px] font-medium text-slate-500">
                              已隐藏
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">最近跟进</div>
                        <div className="mt-1 font-semibold tabular-nums text-slate-900">
                          {activeChannel.lastFollowAt || '-'}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-slate-400">授信账期</div>
                        <div className="mt-1 font-semibold tabular-nums text-[#2356D8]">
                          {credit.termDays}天 · {activeChannel.creditLevel}
                        </div>
                      </div>
                    </div>
                  </DrawerSection>
                )}

                {detailTab === 'performance' && (
                  <DrawerSection
                    title="年度业绩与返点核算"
                    icon={<TrendingUp className="h-3.5 w-3.5" />}
                    tone="emerald"
                  >
                    <div className="space-y-4">
                      <div className="grid grid-cols-3 divide-x divide-[#EDF2F7]">
                        <div className="min-w-0 pr-2">
                          <div className="text-[11px] text-slate-400">年度签约目标</div>
                          <div className="mt-1 text-base font-bold tabular-nums text-slate-900">
                            ¥{(activeChannel.annualTarget || 0).toLocaleString('zh-CN')}万
                          </div>
                        </div>
                        <div className="min-w-0 px-3">
                          <div className="text-[11px] text-slate-400">累计已完成</div>
                          <div className="mt-1 text-base font-bold tabular-nums text-[#2356D8]">
                            ¥{(activeChannel.actualAmount || 0).toLocaleString('zh-CN')}万
                          </div>
                        </div>
                        <div className="min-w-0 pl-3">
                          <div className="text-[11px] text-slate-400">预估年度返点</div>
                          <div className="mt-1 text-base font-bold tabular-nums text-[#0F8A5F]">
                            ¥
                            {(
                              activeChannel.actualAmount *
                              ((parseFloat(activeChannel.rebateRate) || 0) / 100)
                            ).toFixed(1)}
                            万
                          </div>
                        </div>
                      </div>
                      <div className="border-t border-[#EDF2F7] pt-3">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] tabular-nums">
                          <span className="text-slate-500">目标完成进度</span>
                          <span className="font-semibold text-slate-900">{chRate}%</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8EEF5]">
                          <div
                            className={`h-full rounded-full ${
                              chRate >= 100 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                            }`}
                            style={{ width: `${Math.min(100, chRate)}%` }}
                          />
                        </div>
                      </div>

                      {/* 渠道等级阶梯返点与账期政策对照 */}
                      <div className="border-t border-[#EDF2F7] pt-3">
                        <div className="mb-2 flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-700">阶梯返点政策对照</span>
                          <span className="tabular-nums text-slate-400">
                            当前执行 {activeChannel.tier} · {activeChannel.rebateRate}
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="oa-table w-full text-[11.5px] tabular-nums">
                            <thead>
                              <tr>
                                <th className="px-2.5 py-1.5">伙伴等级</th>
                                <th className="px-2.5 py-1.5 text-right">返点比例</th>
                                <th className="px-2.5 py-1.5 text-right">基准年目标</th>
                                <th className="px-2.5 py-1.5 text-right">标准账期</th>
                              </tr>
                            </thead>
                            <tbody>
                              {(['金牌总代', '核心银牌', '认证伙伴'] as const).map((tierKey) => {
                                const pol = crmPolicy.byTier[tierKey];
                                const isCurrent = activeChannel.tier === tierKey;
                                return (
                                  <tr
                                    key={tierKey}
                                    className={`oa-row ${isCurrent ? 'bg-[#EEF3FF]/65' : ''}`}
                                  >
                                    <td className="px-2.5 py-2">
                                      <div className="flex items-center gap-1.5">
                                        <ChannelTierBadge tier={tierKey} />
                                        {isCurrent && (
                                          <span className="rounded bg-[#2356D8] px-1.5 py-0.5 text-[9.5px] font-semibold text-white">
                                            当前
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="px-2.5 py-2 text-right font-bold text-[#0F8A5F]">
                                      {formatRebatePct(pol.rebatePct)}
                                    </td>
                                    <td className="px-2.5 py-2 text-right font-medium text-slate-700">
                                      ¥{pol.defaultTargetWan.toLocaleString('zh-CN')}万
                                    </td>
                                    <td className="px-2.5 py-2 text-right text-slate-600">
                                      {pol.creditDays} 天
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </DrawerSection>
                )}

                {detailTab === 'brands' && (
                  <DrawerSection
                    title="已授牌合作原厂"
                    icon={<Award className="h-3.5 w-3.5" />}
                    tone="indigo"
                  >
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {safeBrands.length === 0 ? (
                        <div className="col-span-full py-6 text-center text-slate-400">
                          暂未登记授权原厂品牌
                        </div>
                      ) : (
                        safeBrands.map((b) => {
                          const canon = canonicalBrandName(b);
                          return (
                            <div
                              key={canon}
                              className="flex items-center justify-between border-b border-[#EDF2F7] py-2.5 last:border-b-0 sm:border-b-0 sm:border-r sm:pr-4 sm:even:border-r-0 sm:even:pr-0"
                            >
                              <VendorLogo brand={canon} size="md" variant="tile" showName />
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                                <ShieldCheck className="h-3 w-3" />
                                已授牌
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </DrawerSection>
                )}

                {detailTab === 'follows' && (
                  <DrawerSection
                    title="跟进时间轴"
                    icon={<MessageSquarePlus className="h-3.5 w-3.5" />}
                    tone="brand"
                  >
                    <div className="space-y-4">
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          value={followText}
                          onChange={(e) => setFollowText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSubmitFollowUp();
                            }
                          }}
                          placeholder="输入本次拜访或商务跟进纪要"
                          className="oa-input min-h-[38px] flex-1 sm:min-h-0"
                        />
                        <button
                          type="button"
                          disabled={submittingFollow || !followText.trim()}
                          onClick={() => void handleSubmitFollowUp()}
                          className="oa-btn-brand h-9 shrink-0 text-xs active:scale-[0.98] disabled:opacity-50 sm:h-auto"
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" />
                          {submittingFollow ? '保存中...' : '记录跟进'}
                        </button>
                      </div>
                      {safeLogs.length === 0 ? (
                        <div className="py-6 text-center text-slate-400">
                          暂无跟进记录，可在上方补充首条拜访纪要
                        </div>
                      ) : (
                        <div className="relative space-y-3 pl-5 before:absolute before:bottom-2 before:left-[7px] before:top-2 before:w-0.5 before:bg-[#DCE3EE]">
                          {safeLogs.map((log, idx) => (
                            <div
                              key={log.id}
                              className="relative border-b border-[#EDF2F7] pb-3 last:border-b-0 last:pb-0"
                            >
                              <span
                                className={`absolute -left-[19px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                                  idx === 0 ? 'bg-[#2356D8]' : 'bg-[#94A3B8]'
                                }`}
                              />
                              <div className="flex items-center justify-between text-[11px] text-slate-400">
                                <span className="font-semibold text-slate-800">{log.operator}</span>
                                <span className="tabular-nums">{log.date}</span>
                              </div>
                              <p className="mt-1 leading-relaxed text-slate-700">{log.content}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </DrawerSection>
                )}

                {detailTab === 'contracts' && (
                  <DrawerSection
                    title="渠道关联履约"
                    icon={<ShieldCheck className="h-3.5 w-3.5" />}
                    tone="emerald"
                  >
                    <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                      <div>
                        <div className="text-[11px] text-slate-400">年度签约合同</div>
                        <div className="mt-1 font-semibold tabular-nums text-slate-900">
                          {activeChannel.contractCount} 份
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">覆盖终端客户</div>
                        <div className="mt-1 font-semibold tabular-nums text-slate-900">
                          {activeChannel.activeCustomers} 家
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">单均合同规模</div>
                        <div className="mt-1 font-semibold tabular-nums text-[#2356D8]">
                          ¥
                          {activeChannel.contractCount > 0
                            ? Math.round(activeChannel.actualAmount / activeChannel.contractCount)
                            : 0}
                          万
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">回款履约率</div>
                        <div className="mt-1 font-semibold tabular-nums text-[#0F8A5F]">94.2%</div>
                      </div>
                    </div>
                  </DrawerSection>
                )}

                {detailTab === 'handover' && (
                  <DrawerSection
                    title="渠道负责人交接"
                    icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                    tone="amber"
                  >
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-[11px] text-slate-400">当前渠道经理</div>
                          <div className="mt-1">
                            <AvatarChip name={activeChannel.owner} showName size="sm" />
                          </div>
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedIds([activeChannel.id]);
                              setHandoverOpen(true);
                            }}
                            className="oa-btn-subtle text-xs"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            发起工作交接
                          </button>
                        )}
                      </div>
                      {handoverLogs.length > 0 && (
                        <div className="border-t border-[#EDF2F7] pt-3">
                          <div className="mb-2 text-[11px] font-medium text-slate-500">
                            交接记录
                          </div>
                          <div className="space-y-2">
                            {handoverLogs.map((log) => (
                              <div
                                key={log.id}
                                className="flex items-center justify-between gap-3 text-[11.5px]"
                              >
                                <span className="text-slate-700">{log.content}</span>
                                <span className="shrink-0 tabular-nums text-slate-400">
                                  {log.date}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </DrawerSection>
                )}

                {detailTab === 'credit' && (
                  <DrawerSection
                    title="资质信用与授信额度"
                    icon={<CreditCard className="h-3.5 w-3.5" />}
                    tone="emerald"
                  >
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                        <div>
                          <div className="text-[11px] text-slate-400">资信评级</div>
                          <div className="mt-1 font-bold text-[#0F8A5F]">
                            {activeChannel.creditLevel}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">授信总额度</div>
                          <div className="mt-1 font-bold tabular-nums text-[#2356D8]">
                            ¥{credit.creditLimitWan}万
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">已用 / 可用额度</div>
                          <div className="mt-1 tabular-nums text-slate-800">
                            ¥{credit.creditUsedWan}万 /{' '}
                            <strong className="text-[#0F8A5F]">¥{credit.availableWan}万</strong>
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">标准授信账期</div>
                          <div className="mt-1 font-semibold tabular-nums text-slate-900">
                            {credit.termDays} 天
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">协议有效期</div>
                          <div className="mt-1 font-semibold tabular-nums text-slate-900">
                            至 {credit.validUntil}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-400">资质复核状态</div>
                          <div className="mt-1 font-semibold text-slate-900">
                            {credit.auditStatus}
                          </div>
                        </div>
                      </div>
                      <div className="border-t border-[#EDF2F7] pt-3">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] tabular-nums">
                          <span className="text-slate-500">授信额度占用率</span>
                          <span className="font-semibold text-slate-900">
                            {credit.utilizationPct}%
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-[#E8EEF5]">
                          <div
                            className={`h-full rounded-full ${
                              credit.utilizationPct >= 80 ? 'bg-[#D97706]' : 'bg-[#2356D8]'
                            }`}
                            style={{ width: `${credit.utilizationPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </DrawerSection>
                )}
                </motion.div>
                </AnimatePresence>
              </div>
            );
          })()}
      </Drawer>

      {/* 批量工作交接弹窗（复选 + antd Select 选接手人） */}
      <Modal
        open={handoverOpen}
        onClose={() => setHandoverOpen(false)}
        title="渠道伙伴批量交接"
        badge={
          <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8]">
            {selectedIds.length} 家
          </span>
        }
        icon={<ArrowRightLeft className="h-4 w-4" />}
        footer={
          <>
            <button
              type="button"
              onClick={() => setHandoverOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!selectedIds.length || !targetOwner || submittingHandover}
              onClick={() => void handleConfirmHandover()}
              className="oa-btn-primary text-xs active:scale-[0.98] disabled:opacity-50"
            >
              {submittingHandover ? '交接中...' : '确认交接'}
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">待交接渠道</label>
            <div className="flex flex-wrap gap-1.5">
              {selectedChannels.map((ch) => (
                <span
                  key={ch.id}
                  className="inline-flex items-center gap-1 rounded-full bg-[#F3F6FA] px-2.5 py-1 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-[#DCE3EE]"
                >
                  <span className="max-w-[200px] truncate">{ch.name}</span>
                  {selectedChannels.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds((prev) => prev.filter((id) => id !== ch.id))
                      }
                      className="text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">接收渠道经理</label>
            <Select
              showSearch
              value={targetOwner}
              onChange={setTargetOwner}
              placeholder="选择接手人"
              className="w-full"
              optionFilterProp="label"
              options={activeEmployees.map((emp) => ({
                value: emp.name,
                label: `${emp.name} · ${emp.deptName}（${emp.title}）`,
              }))}
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">交接原因</label>
            <Select
              value={handoverReason}
              onChange={setHandoverReason}
              className="w-full"
              options={[
                { value: '区域调岗', label: '区域调岗' },
                { value: '离职交接', label: '离职交接' },
                { value: '大区统筹调整', label: '大区统筹调整' },
              ]}
            />
          </div>
        </div>
      </Modal>

      {/* 新增渠道弹窗 */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新增渠道伙伴"
        icon={<Building2 className="h-4 w-4" />}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submittingCreate || !draftName.trim()}
              onClick={() => void handleCreateChannel()}
              className="oa-btn-primary text-xs active:scale-[0.98] disabled:opacity-50"
            >
              {submittingCreate ? '提交中...' : '提交建档'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">渠道企业全称 *</label>
            <input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="输入企业全称"
              className="oa-input"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">分层等级</label>
              <Select
                value={draftTier}
                onChange={(v) => {
                  const nextTier = v as ChannelPartnerRecord['tier'];
                  setDraftTier(nextTier);
                  setDraftTarget(String(crmPolicy.byTier[nextTier].defaultTargetWan));
                }}
                className="w-full"
                options={(
                  ['金牌总代', '核心银牌', '认证伙伴'] as const
                ).map((t) => ({
                  value: t,
                  label: `${t}（返点 ${formatRebatePct(crmPolicy.byTier[t].rebatePct)}）`,
                }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">归属大区</label>
              <Select
                value={draftRegion}
                onChange={(v) => setDraftRegion(v as ChannelPartnerRecord['region'])}
                className="w-full"
                options={[
                  { value: '华南大区', label: '华南大区' },
                  { value: '华东大区', label: '华东大区' },
                  { value: '华北大区', label: '华北大区' },
                  { value: '西南大区', label: '西南大区' },
                ]}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">渠道经理</label>
              <Select
                showSearch
                value={draftOwner}
                onChange={setDraftOwner}
                className="w-full"
                optionFilterProp="label"
                options={activeEmployees.map((emp) => ({
                  value: emp.name,
                  label: `${emp.name}（${emp.deptName}）`,
                }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">资信评级</label>
              <Select
                value={draftCreditLevel}
                onChange={(v) => setDraftCreditLevel(v as ChannelPartnerRecord['creditLevel'])}
                className="w-full"
                options={[
                  { value: 'AAA', label: `AAA（${crmPolicy.byTier.金牌总代.creditDays}天账期）` },
                  { value: 'AA', label: `AA（${crmPolicy.byTier.核心银牌.creditDays}天账期）` },
                  { value: 'A', label: `A（${crmPolicy.byTier.认证伙伴.creditDays}天账期）` },
                ]}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">授权原厂品牌</label>
            <Select
              mode="multiple"
              value={draftBrands}
              onChange={setDraftBrands}
              placeholder="选择授权品牌"
              optionFilterProp="value"
              className="w-full"
              options={CHANNEL_BRAND_OPTIONS.map((b) => ({
                value: b,
                label: <VendorLogo brand={b} size="xs" showName />,
              }))}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">年度目标（万元）</label>
              <input
                value={draftTarget}
                onChange={(e) => setDraftTarget(e.target.value)}
                placeholder="800"
                className="oa-input tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">主要联系人</label>
              <input
                value={draftContact}
                onChange={(e) => setDraftContact(e.target.value)}
                placeholder="联系人姓名"
                className="oa-input"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">联系电话</label>
            <input
              value={draftPhone}
              onChange={(e) => setDraftPhone(e.target.value)}
              placeholder="输入手机号码"
              className="oa-input font-mono tabular-nums"
            />
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
