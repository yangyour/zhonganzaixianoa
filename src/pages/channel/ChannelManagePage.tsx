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
  TrendingUp,
  X,
} from 'lucide-react';
import { Drawer, DrawerKvGrid, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { maskPhone } from '@/components/common/PermissionGuard';
import { VENDOR_REGISTRY, VendorLogo } from '@/components/common/VendorLogo';
import { RingGauge } from '@/components/ui/DataVizKit';
import {
  ActionPill,
  AvatarChip,
  DataTableCard,
  FilterToolbar,
  MetricBand,
  MetricTile,
  PageShell,
  ProgressBar,
  SearchPillInput,
  SegmentedTabs,
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import {
  assetChannelApi,
  canonicalBrandName,
  getChannelCreditProfile,
} from '@/services/api/assetChannel.api';
import { API_MODE } from '@/services/http';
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
  ...Object.fromEntries(ORG_EMPLOYEES.map((e) => [e.id, e.name])),
  ...Object.fromEntries(ORG_EMPLOYEES.map((e) => [`user:${e.username}`, e.name])),
};

const TIER_DEFAULT_TARGET: Record<ChannelPartnerRecord['tier'], number> = {
  金牌总代: 1200,
  核心银牌: 600,
  认证伙伴: 100,
};

const TIER_DEFAULT_REBATE: Record<ChannelPartnerRecord['tier'], string> = {
  金牌总代: '6.0%',
  核心银牌: '5.0%',
  认证伙伴: '4.0%',
};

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

function normalizeChannelRecord(raw: unknown): NormalizedChannelRecord {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const tier = normalizeChannelTier(r.tier ?? r.level);
  const region = normalizeChannelRegion(r.region);
  const status = normalizeChannelStatus(r.status);

  const explicitActual = toFiniteNumber(r.actualAmount);
  const outputWan = toWanFromYuan(r.annualOutput);
  const actualAmount = Math.max(0, explicitActual ?? outputWan ?? 0);

  const explicitCreditWan = toFiniteNumber(r.creditLimitWan);
  const creditWanFromYuan = toWanFromYuan(r.creditLimit);
  const remoteCreditLimitWan = explicitCreditWan ?? creditWanFromYuan ?? undefined;

  const explicitTarget = toFiniteNumber(r.annualTarget);
  const derivedTarget = Math.max(
    TIER_DEFAULT_TARGET[tier],
    actualAmount > 0 ? Math.round((actualAmount * 1.12) / 10) * 10 : TIER_DEFAULT_TARGET[tier]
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
      : OWNER_ID_NAME_MAP[ownerIdRaw] ||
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
            l.operator ?? OWNER_ID_NAME_MAP[String(l.operatorId ?? '')] ?? '渠道运营'
          ),
          content: String(l.content ?? ''),
        }))
    : [];

  const rebateRate =
    typeof r.rebateRate === 'string' && r.rebateRate.trim()
      ? r.rebateRate.trim()
      : TIER_DEFAULT_REBATE[tier];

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
  const [keyword, setKeyword] = useState('');
  const debouncedKw = useDebouncedValue(keyword, 180);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [remoteChannels, setRemoteChannels] = useState<NormalizedChannelRecord[] | null>(null);
  const [allRemoteChannels, setAllRemoteChannels] = useState<NormalizedChannelRecord[] | null>(null);
  const [reloadSeq, setReloadSeq] = useState(0);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<
    'overview' | 'performance' | 'brands' | 'follows' | 'contracts' | 'handover' | 'credit'
  >('overview');
  const [followText, setFollowText] = useState('');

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

  const activeEmployees = useMemo(
    () => ORG_EMPLOYEES.filter((e) => e.status !== '已离职'),
    []
  );

  const normalizedStoreChannels = useMemo(
    () => channels.map((c) => normalizeChannelRecord(c)),
    [channels]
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
      return;
    }
    const controller = new AbortController();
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
            normalizeChannelRecord(item)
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
      });
    return () => controller.abort();
  }, [currentUserId, activeMode, tierTab, regionFilter, onlyOverdue, debouncedKw, reloadSeq]);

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
      if (onlyOverdue && c.overdueFollowDays <= 14) return false;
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
    const overdueCount = sourceChannels.filter((c) => (c.overdueFollowDays || 0) > 14).length;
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
    if (!activeChannel || !followText.trim()) return;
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
  };

  const handleConfirmHandover = async () => {
    if (!selectedIds.length || !targetOwner) return;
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
  };

  const handleCreateChannel = async () => {
    if (!draftName.trim()) {
      pushToast('请填写渠道企业名称', 'warning');
      return;
    }
    const rebateRate =
      draftTier === '金牌总代' ? '6.0%' : draftTier === '核心银牌' ? '5.0%' : '4.0%';
    const brandsToUse = draftBrands.length ? draftBrands : ['华为', '深信服'];
    const payload = {
      name: draftName.trim(),
      tier: draftTier,
      region: draftRegion,
      status: '准入审核' as const,
      owner: draftOwner || '陈志远',
      annualTarget: Math.max(100, Number(draftTarget) || 600),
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
  };

  return (
    <PageShell>
      {/* 单行工具条：双视图切换 + 等级筛选 + 大区 + 搜索 + 批量交接/导出/新增 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="channel-view-mode"
            value={activeMode}
            onChange={(v) => {
              setActiveMode(v as 'archive' | 'operation');
              setSelectedIds([]);
            }}
            options={[
              { value: 'archive', label: '渠道档案', icon: <Building2 className="h-3.5 w-3.5" /> },
              { value: 'operation', label: '渠道经营', icon: <TrendingUp className="h-3.5 w-3.5" /> },
            ]}
          />

          <span className="hidden h-4 w-px bg-[#DCE3EE] md:inline-block" aria-hidden="true" />

          <SegmentedTabs
            layoutId={`channel-tier-${activeMode}`}
            value={tierTab}
            onChange={(v) => setTierTab(v as '全部' | ChannelPartnerRecord['tier'])}
            options={[
              { value: '全部', label: '全部', count: sourceChannels.length },
              { value: '金牌总代', label: '金牌总代' },
              { value: '核心银牌', label: '核心银牌' },
              { value: '认证伙伴', label: '认证伙伴' },
            ]}
          />

          <Select
            value={regionFilter}
            onChange={setRegionFilter}
            size="small"
            className="w-[108px]"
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
            placeholder="搜索渠道 / 编码 / 负责人"
            widthClass="w-48"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && canManage && (
            <button
              type="button"
              onClick={() => setHandoverOpen(true)}
              className="oa-btn-subtle h-8 px-3 text-xs"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              <span className="tabular-nums">批量交接 ({selectedIds.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExport}
            className={`oa-btn-ghost h-8 px-3 text-xs ${!canExport ? 'opacity-55' : ''}`}
          >
            <Download className="h-3.5 w-3.5" />
            导出
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="oa-btn-primary h-8 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              新增渠道
            </button>
          )}
        </div>
      </FilterToolbar>

      {/* 随双视图自适应的指标带 */}
      {activeMode === 'archive' ? (
        <MetricBand cols={4}>
          <MetricTile
            label="签约渠道伙伴"
            value={sourceChannels.length}
            unit="家"
            tone="brand"
            sparkline={[3, 4, 4, 5, 5, sourceChannels.length]}
            icon={<Building2 className="h-3.5 w-3.5" />}
            onClick={() => setOnlyOverdue(false)}
          />
          <MetricTile
            label="渠道总授信额度"
            value={`¥${metrics.totalCreditLimit.toLocaleString('zh-CN')}万`}
            tone="brand"
            icon={<CreditCard className="h-3.5 w-3.5" />}
          />
          <MetricTile
            label="金牌总代"
            value={metrics.goldCount}
            unit={`家 · 占比 ${sourceChannels.length ? Math.round((metrics.goldCount / sourceChannels.length) * 100) : 0}%`}
            tone="amber"
            icon={<Crown className="h-3.5 w-3.5" />}
            onClick={() => setTierTab((prev) => (prev === '金牌总代' ? '全部' : '金牌总代'))}
          />
          <MetricTile
            label="超14天未访预警"
            value={metrics.overdueCount}
            unit="家"
            subLabel={onlyOverdue ? '已筛选超期项' : undefined}
            tone="rose"
            highlight={onlyOverdue}
            icon={<AlertTriangle className="h-3.5 w-3.5" />}
            onClick={() => setOnlyOverdue((v) => !v)}
          />
        </MetricBand>
      ) : (
        <MetricBand cols={4}>
          <MetricTile
            label="渠道累计签约额"
            value={`¥${metrics.totalActual.toLocaleString('zh-CN')}万`}
            trend="+31.4%"
            sparkline={[3800, 4200, 4700, 5200, 5750, metrics.totalActual]}
            tone="emerald"
            icon={<TrendingUp className="h-3.5 w-3.5" />}
          />
          <MetricTile
            label="年度渠道达成率"
            value={`${metrics.rate}%`}
            progress={Math.min(100, Math.round(Number(metrics.rate)))}
            tone="brand"
            icon={<Award className="h-3.5 w-3.5" />}
          />
          <MetricTile
            label="预估年度返点"
            value={`¥${metrics.estRebateWan.toLocaleString('zh-CN')}万`}
            tone="brand"
            icon={<CreditCard className="h-3.5 w-3.5" />}
          />
          <MetricTile
            label="超14天未访预警"
            value={metrics.overdueCount}
            unit="家"
            subLabel={onlyOverdue ? '已筛选超期项' : undefined}
            tone="rose"
            highlight={onlyOverdue}
            icon={<AlertTriangle className="h-3.5 w-3.5" />}
            onClick={() => setOnlyOverdue((v) => !v)}
          />
        </MetricBand>
      )}

      {/* 双视图统一数据表格 */}
      <DataTableCard>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeMode}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-x-auto"
          >
            <table className="oa-table min-w-[1040px] text-xs">
              <thead>
                <tr>
                  <th className="w-10 py-2.5 pl-5 pr-2">
                    <input
                      type="checkbox"
                      checked={
                        filtered.length > 0 &&
                        filtered.every((c) => selectedIds.includes(c.id))
                      }
                      onChange={toggleAllCurrent}
                    />
                  </th>
                  <th className="px-3 py-2.5">编码</th>
                  <th className="px-3 py-2.5">渠道伙伴与授权品牌</th>
                  <th className="px-3 py-2.5">分层 / 大区</th>
                  <th className="px-3 py-2.5">状态</th>
                  <th className="px-3 py-2.5">渠道经理</th>
                  {activeMode === 'archive' ? (
                    <>
                      <th className="w-40 px-3 py-2.5">授信额度</th>
                      <th className="px-3 py-2.5">履约规模</th>
                    </>
                  ) : (
                    <>
                      <th className="w-44 px-3 py-2.5">年度业绩达成</th>
                      <th className="px-3 py-2.5">返点 / 授信</th>
                    </>
                  )}
                  <th className="px-3 py-2.5">未访预警</th>
                  <th className="px-3 py-2.5">主要联系人</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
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
                ) : (
                  filtered.map((ch) => {
                    const pct = Math.min(
                      100,
                      Math.round(((ch.actualAmount || 0) / Math.max(1, ch.annualTarget || 1)) * 100)
                    );
                    const credit = resolveChannelCredit(ch);
                    const overdueHigh = (ch.overdueFollowDays || 0) >= 30;
                    const overdueMed = (ch.overdueFollowDays || 0) > 14 && !overdueHigh;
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
                          className="py-3 pl-5 pr-2"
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
                        <td className="px-3 py-3">
                          <CodeChip value={ch.code} />
                        </td>
                        <td className="px-3 py-3 font-semibold text-slate-900">
                          <div className="flex items-center gap-1.5 group-hover:text-[#2356D8]">
                            <span>{ch.name}</span>
                            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/70">
                              <ShieldCheck className="h-2.5 w-2.5" />
                              {ch.creditLevel}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {(ch.brands || []).map((b) => (
                              <VendorLogo
                                key={b}
                                brand={b}
                                size="xs"
                                variant="pill"
                                className="!px-2 !py-0.5 !text-[10px] !font-medium"
                              />
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <ChannelTierBadge tier={ch.tier} />
                          <div className="mt-1 text-[11px] text-slate-400">{ch.region}</div>
                        </td>
                        <td className="px-3 py-3">
                          <ChannelStatusBadge status={ch.status} />
                        </td>
                        <td className="px-3 py-3">
                          <AvatarChip name={ch.owner} showName size="sm" />
                        </td>

                        {activeMode === 'archive' ? (
                          <>
                            <td className="px-3 py-3 tabular-nums">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-bold text-slate-900">
                                  ¥{credit.creditLimitWan}万
                                </span>
                                <span className="text-slate-400">{credit.termDays}天账期</span>
                              </div>
                              <div className="mt-1">
                                <ProgressBar
                                  value={credit.utilizationPct}
                                  tone={
                                    credit.utilizationPct >= 80
                                      ? 'amber'
                                      : 'brand'
                                  }
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3 tabular-nums">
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
                            <td className="px-3 py-3">
                              <div className="flex items-center justify-between text-[11px] tabular-nums">
                                <span className="font-bold text-slate-900">
                                  ¥{ch.actualAmount}万
                                </span>
                                <span className="text-slate-400">
                                  目标 {ch.annualTarget}万
                                </span>
                              </div>
                              <div className="mt-1">
                                <ProgressBar
                                  value={pct}
                                  tone={
                                    pct >= 100
                                      ? 'emerald'
                                      : pct < 65
                                      ? 'amber'
                                      : 'brand'
                                  }
                                />
                              </div>
                            </td>
                            <td className="px-3 py-3 tabular-nums">
                              <div className="font-semibold text-[#0F8A5F]">
                                {ch.rebateRate}{' '}
                                <span className="font-normal text-slate-400">
                                  (¥{estRebate}万)
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500">
                                授信 ¥{credit.creditLimitWan}万
                              </div>
                            </td>
                          </>
                        )}

                        <td className="px-3 py-3 tabular-nums">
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
                            <span>{ch.overdueFollowDays} 天</span>
                          </span>
                          <div className="mt-0.5 text-[10.5px] text-slate-400">
                            {ch.lastFollowAt || '-'}
                          </div>
                        </td>

                        <td className="px-3 py-3">
                          <div className="font-medium text-slate-700">{ch.contactName}</div>
                          <div className="flex items-center gap-1 font-mono text-[11px] text-slate-400">
                            <span>{formatSafePhone(ch.contactPhone, canUnmaskPhone)}</span>
                            {!canUnmaskPhone && ch.contactPhone && (
                              <Lock className="h-2.5 w-2.5 shrink-0 text-slate-300" />
                            )}
                          </div>
                        </td>

                        <td
                          className="py-3 pl-3 pr-5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <ActionPill
                            onClick={() => {
                              setDetailId(ch.id);
                              setDetailTab('follows');
                            }}
                          >
                            写跟进
                          </ActionPill>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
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
        tone={activeChannel && activeChannel.overdueFollowDays > 14 ? 'rose' : 'brand'}
        widthClass="max-w-3xl"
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
              <div className="space-y-4 text-xs">
                {/* 顶部指标速览 */}
                <DrawerSection>
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <div className="flex shrink-0 items-center gap-3.5 sm:border-r sm:border-[#EDF2F7] sm:pr-5">
                      <RingGauge
                        value={chRate}
                        size={62}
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
                    <DrawerKvGrid
                      cols={3}
                      className="flex-1"
                      items={[
                        {
                          label: '授信额度',
                          value: (
                            <span className="tabular-nums text-[#2356D8]">
                              ¥{credit.creditLimitWan}万
                            </span>
                          ),
                        },
                        {
                          label: '阶梯返点',
                          value: (
                            <span className="tabular-nums text-[#0F8A5F]">
                              {activeChannel.rebateRate}
                            </span>
                          ),
                        },
                        {
                          label: '未访天数',
                          value: (
                            <span
                              className={`tabular-nums ${
                                activeChannel.overdueFollowDays > 14
                                  ? 'text-[#DC2626]'
                                  : 'text-slate-900'
                              }`}
                            >
                              {activeChannel.overdueFollowDays} 天
                            </span>
                          ),
                        },
                      ]}
                    />
                  </div>
                </DrawerSection>

                <SegmentedTabs
                  layoutId="channel-drawer-tabs"
                  value={detailTab}
                  onChange={(v) => setDetailTab(v as typeof detailTab)}
                  options={[
                    { value: 'overview', label: '基础档案' },
                    { value: 'performance', label: '业绩返点' },
                    { value: 'brands', label: '授权品牌', count: safeBrands.length },
                    { value: 'follows', label: '跟进时间轴', count: safeLogs.length },
                    { value: 'contracts', label: '关联履约', count: activeChannel.contractCount },
                    { value: 'handover', label: '工作交接' },
                    { value: 'credit', label: '资质信用' },
                  ]}
                />

                {detailTab === 'overview' && (
                  <DrawerSection
                    title="渠道基础档案"
                    icon={<Building2 className="h-3.5 w-3.5" />}
                    tone="brand"
                  >
                    <DrawerKvGrid
                      cols={2}
                      items={[
                        { label: '渠道编码', value: <CodeChip value={activeChannel.code} /> },
                        { label: '分层等级', value: <ChannelTierBadge tier={activeChannel.tier} /> },
                        { label: '归属大区', value: activeChannel.region },
                        { label: '渠道经理', value: <AvatarChip name={activeChannel.owner} showName size="sm" /> },
                        { label: '主要联系人', value: activeChannel.contactName },
                        {
                          label: '联系电话',
                          value: (
                            <span className="inline-flex items-center gap-1.5 font-mono">
                              <span>
                                {formatSafePhone(activeChannel.contactPhone, canUnmaskPhone)}
                              </span>
                              {!canUnmaskPhone && activeChannel.contactPhone && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-sans text-slate-500">
                                  已脱敏
                                </span>
                              )}
                            </span>
                          ),
                        },
                        {
                          label: '最近跟进',
                          value: <span className="tabular-nums">{activeChannel.lastFollowAt || '-'}</span>,
                        },
                        {
                          label: '授信额度',
                          value: (
                            <span className="font-semibold tabular-nums text-[#2356D8]">
                              ¥{credit.creditLimitWan}万（{activeChannel.creditLevel}）
                            </span>
                          ),
                        },
                      ]}
                    />
                  </DrawerSection>
                )}

                {detailTab === 'performance' && (
                  <DrawerSection
                    title="年度业绩与返点核算"
                    icon={<TrendingUp className="h-3.5 w-3.5" />}
                    tone="emerald"
                  >
                    <div className="space-y-4">
                      <DrawerKvGrid
                        cols={3}
                        items={[
                          {
                            label: '年度签约目标',
                            value: (
                              <span className="text-base tabular-nums">
                                ¥{activeChannel.annualTarget}万
                              </span>
                            ),
                          },
                          {
                            label: '累计已完成',
                            value: (
                              <span className="text-base tabular-nums text-[#2356D8]">
                                ¥{activeChannel.actualAmount}万
                              </span>
                            ),
                          },
                          {
                            label: '预估年度返点',
                            value: (
                              <span className="text-base tabular-nums text-[#0F8A5F]">
                                ¥
                                {(
                                  activeChannel.actualAmount *
                                  ((parseFloat(activeChannel.rebateRate) || 0) / 100)
                                ).toFixed(1)}
                                万
                              </span>
                            ),
                          },
                        ]}
                      />
                      <div className="border-t border-[#EDF2F7] pt-3">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] tabular-nums">
                          <span className="text-slate-500">目标完成进度</span>
                          <span className="font-semibold text-slate-900">{chRate}%</span>
                        </div>
                        <ProgressBar
                          value={Math.min(100, chRate)}
                          tone={chRate >= 100 ? 'emerald' : 'brand'}
                        />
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
                        safeBrands.map((b) => (
                          <div
                            key={b}
                            className="flex items-center justify-between border-b border-[#EDF2F7] py-2.5 last:border-b-0 sm:border-b-0 sm:border-r sm:pr-4 sm:even:border-r-0 sm:even:pr-0"
                          >
                            <VendorLogo brand={b} size="md" variant="tile" showName />
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200/80">
                              <ShieldCheck className="h-3 w-3" />
                              已授牌
                            </span>
                          </div>
                        ))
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
                      <div className="flex gap-2">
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
                          className="oa-input flex-1"
                        />
                        <button
                          type="button"
                          onClick={() => void handleSubmitFollowUp()}
                          className="oa-btn-brand shrink-0 text-xs"
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" />
                          记录跟进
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
                    <DrawerKvGrid
                      cols={2}
                      items={[
                        {
                          label: '年度签约合同',
                          value: (
                            <span className="tabular-nums">{activeChannel.contractCount} 份</span>
                          ),
                        },
                        {
                          label: '覆盖终端客户',
                          value: (
                            <span className="tabular-nums">{activeChannel.activeCustomers} 家</span>
                          ),
                        },
                        {
                          label: '单均合同规模',
                          value: (
                            <span className="tabular-nums text-[#2356D8]">
                              ¥
                              {activeChannel.contractCount > 0
                                ? Math.round(
                                    activeChannel.actualAmount / activeChannel.contractCount
                                  )
                                : 0}
                              万
                            </span>
                          ),
                        },
                        {
                          label: '回款履约率',
                          value: <span className="tabular-nums text-[#0F8A5F]">94.2%</span>,
                        },
                      ]}
                    />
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
                      <DrawerKvGrid
                        cols={2}
                        items={[
                          {
                            label: '资信评级',
                            value: (
                              <span className="font-bold text-[#0F8A5F]">
                                {activeChannel.creditLevel}
                              </span>
                            ),
                          },
                          {
                            label: '授信总额度',
                            value: (
                              <span className="font-bold tabular-nums text-[#2356D8]">
                                ¥{credit.creditLimitWan}万
                              </span>
                            ),
                          },
                          {
                            label: '已用 / 可用额度',
                            value: (
                              <span className="tabular-nums">
                                ¥{credit.creditUsedWan}万 /{' '}
                                <strong className="text-[#0F8A5F]">¥{credit.availableWan}万</strong>
                              </span>
                            ),
                          },
                          {
                            label: '标准授信账期',
                            value: <span className="tabular-nums">{credit.termDays} 天</span>,
                          },
                          {
                            label: '协议有效期',
                            value: <span className="tabular-nums">至 {credit.validUntil}</span>,
                          },
                          { label: '资质复核状态', value: credit.auditStatus },
                        ]}
                      />
                      <div className="border-t border-[#EDF2F7] pt-3">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] tabular-nums">
                          <span className="text-slate-500">授信额度占用率</span>
                          <span className="font-semibold text-slate-900">
                            {credit.utilizationPct}%
                          </span>
                        </div>
                        <ProgressBar
                          value={credit.utilizationPct}
                          tone={credit.utilizationPct >= 80 ? 'amber' : 'brand'}
                        />
                      </div>
                    </div>
                  </DrawerSection>
                )}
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
              disabled={!selectedIds.length || !targetOwner}
              onClick={() => void handleConfirmHandover()}
              className="oa-btn-primary text-xs"
            >
              确认交接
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
                label: `${emp.name} · ${emp.dept}（${emp.title}）`,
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
              onClick={() => void handleCreateChannel()}
              className="oa-btn-primary text-xs"
            >
              提交建档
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">分层等级</label>
              <Select
                value={draftTier}
                onChange={(v) => setDraftTier(v as ChannelPartnerRecord['tier'])}
                className="w-full"
                options={[
                  { value: '金牌总代', label: '金牌总代' },
                  { value: '核心银牌', label: '核心银牌' },
                  { value: '认证伙伴', label: '认证伙伴' },
                ]}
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
          <div className="grid grid-cols-2 gap-3">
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
                  label: `${emp.name}（${emp.dept}）`,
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
                  { value: 'AAA', label: 'AAA（90天账期）' },
                  { value: 'AA', label: 'AA（60天账期）' },
                  { value: 'A', label: 'A（30天账期）' },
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
          <div className="grid grid-cols-2 gap-3">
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
