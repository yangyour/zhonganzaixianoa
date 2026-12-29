import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Headphones,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  PackageCheck,
  RefreshCw,
  Send,
  Server,
  Smartphone,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { BrandLogoLockup } from '@/components/common/BrandCrest';
import { BRAND_CONFIG } from '@/config/brand';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { API_MODE } from '@/services/http';
import {
  clearClientSpaceSession,
  getClientSpaceOverview,
  getClientSpaceSession,
  saveClientSpaceSession,
  submitClientSpaceInquiry,
  verifyClientSpaceAccess,
  type ClientSpaceAssetItem,
  type ClientSpaceInquiryType,
  type ClientSpaceOverview,
  type ClientSpaceSession,
  type SubmitClientSpaceInquiryResult,
} from '@/services/api/clientSpace.api';

interface ClientServiceSpacePageProps {
  spaceToken?: string;
}
type SectionFilter = 'all' | 'deliveries' | 'assets' | 'entitlements' | 'tickets';

const SPACE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const INQUIRY_OPTIONS: Array<{ value: ClientSpaceInquiryType; label: string }> = [
  { value: 'renewal', label: '维保续保' },
  { value: 'expansion', label: '扩容增购' },
  { value: 'new_service', label: '新增服务' },
];

function calcRemainingDays(dateStr: string): number | null {
  const target = new Date(dateStr);
  return Number.isNaN(target.getTime())
    ? null
    : Math.ceil((target.getTime() - Date.now()) / 86400000);
}

function assetStatusBadge(asset: ClientSpaceAssetItem): { text: string; cls: string } {
  const days = calcRemainingDays(asset.warrantyEndDate);
  if (asset.status === '已过保' || (days !== null && days < 0)) {
    return { text: '已过保', cls: 'bg-rose-50 text-[#DC2626] ring-rose-200' };
  }
  if (asset.status === '临期' || (days !== null && days <= 60)) {
    return {
      text: days !== null ? `余 ${days} 天` : '即将到期',
      cls: 'bg-amber-50 text-[#B45309] ring-amber-200',
    };
  }
  return { text: '在保正常', cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200' };
}

function ticketStatusCls(status: string): string {
  if (status.includes('完成') || status.includes('关闭')) {
    return 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200';
  }
  if (status.includes('处理') || status.includes('排查')) {
    return 'bg-[#EEF3FF] text-[#2356D8] ring-[#C7D8FE]';
  }
  return 'bg-amber-50 text-[#B45309] ring-amber-200';
}

export const ClientServiceSpacePage: React.FC<ClientServiceSpacePageProps> = ({
  spaceToken: propToken,
}) => {
  const params = useParams<{ spaceToken?: string }>();
  const spaceToken = propToken || params.spaceToken || 'demo-ka';

  const [session, setSession] = useState<ClientSpaceSession | null>(() =>
    getClientSpaceSession(spaceToken)
  );
  const [phoneTail, setPhoneTail] = useState('');
  const [accessPin, setAccessPin] = useState('');
  const phoneInputRef = useRef<HTMLInputElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyErrorSeq, setVerifyErrorSeq] = useState(0);
  const [overview, setOverview] = useState<ClientSpaceOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [section, setSection] = useState<SectionFilter>('all');

  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [inquiryType, setInquiryType] = useState<ClientSpaceInquiryType>('renewal');
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [contactName, setContactName] = useState('');
  const [requirementNote, setRequirementNote] = useState('');
  const [submittingInquiry, setSubmittingInquiry] = useState(false);
  const [inquiryError, setInquiryError] = useState<string | null>(null);
  const [inquiryReceipt, setInquiryReceipt] = useState<SubmitClientSpaceInquiryResult | null>(null);
  const [copiedInquiryId, setCopiedInquiryId] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setSession(getClientSpaceSession(spaceToken));
    setVerifyError(null);
  }, [spaceToken]);

  useEffect(() => {
    document.title = overview?.customerName
      ? `${overview.customerName} · 客户服务空间`
      : `客户服务空间 · ${BRAND_CONFIG.shortName}`;
  }, [overview?.customerName]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const loadOverview = useCallback(
    async (activeSession: ClientSpaceSession, signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const data = await getClientSpaceOverview(activeSession.sessionToken, signal);
        if (!signal?.aborted) setOverview(data);
      } catch (err) {
        if (signal?.aborted) return;
        const msg = err instanceof Error ? err.message : '加载服务空间失败';
        if (msg.includes('过期') || msg.includes('无效') || msg.includes('401')) {
          clearClientSpaceSession(spaceToken);
          setSession(null);
          setVerifyError('访问会话已过期，请重新验证身份');
          setVerifyErrorSeq((s) => s + 1);
        } else {
          setLoadError(msg);
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [spaceToken]
  );

  useEffect(() => {
    if (!session) {
      setOverview(null);
      return;
    }
    const controller = new AbortController();
    void loadOverview(session, controller.signal);
    return () => controller.abort();
  }, [session, loadOverview]);

  const triggerVerifyError = (msg: string, target?: 'phone' | 'pin') => {
    setVerifyError(msg);
    setVerifyErrorSeq((s) => s + 1);
    if (target === 'phone') phoneInputRef.current?.focus();
    else if (target === 'pin') pinInputRef.current?.focus();
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;
    if (!/^\d{4}$/.test(phoneTail.trim())) {
      triggerVerifyError('请输入联系人手机后 4 位数字', 'phone');
      return;
    }
    if (!/^\d{6}$/.test(accessPin.trim())) {
      triggerVerifyError('请输入 6 位数字访问口令', 'pin');
      return;
    }
    setVerifying(true);
    setVerifyError(null);
    try {
      const nextSession = await verifyClientSpaceAccess(spaceToken, {
        phoneTail: phoneTail.trim(),
        accessPin: accessPin.trim(),
      });
      saveClientSpaceSession(spaceToken, nextSession);
      setSession(nextSession);
    } catch (err) {
      triggerVerifyError(err instanceof Error ? err.message : '身份验证失败，请核对后重试');
    } finally {
      setVerifying(false);
    }
  };

  const handleLogout = () => {
    clearClientSpaceSession(spaceToken);
    setSession(null);
    setOverview(null);
    setPhoneTail('');
    setAccessPin('');
  };

  useEffect(() => {
    if (!inquiryOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInquiryOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inquiryOpen]);

  const openInquiryModal = (type: ClientSpaceInquiryType, presetAssetId?: string) => {
    setInquiryType(type);
    setSelectedAssetIds(presetAssetId ? [presetAssetId] : []);
    setInquiryError(null);
    setInquiryReceipt(null);
    setCopiedInquiryId(false);
    setInquiryOpen(true);
  };

  const handleCopyInquiryId = (id: string) => {
    navigator.clipboard?.writeText(id).catch(() => {});
    setCopiedInquiryId(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedInquiryId(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || submittingInquiry) return;
    if (!contactName.trim()) {
      setInquiryError('请填写联系人姓名');
      return;
    }
    if (!requirementNote.trim()) {
      setInquiryError('请简述续保或扩容需求');
      return;
    }
    setSubmittingInquiry(true);
    setInquiryError(null);
    try {
      const res = await submitClientSpaceInquiry(session.sessionToken, {
        inquiryType,
        assetIds: selectedAssetIds.length > 0 ? selectedAssetIds : undefined,
        contactName: contactName.trim(),
        requirementNote: requirementNote.trim(),
      });
      setInquiryReceipt(res);
      setRequirementNote('');
    } catch (err) {
      setInquiryError(err instanceof Error ? err.message : '提交失败，请稍后重试');
    } finally {
      setSubmittingInquiry(false);
    }
  };

  const expiringAssetCount = useMemo(
    () =>
      (overview?.coveredAssets || []).filter((a) => {
        const d = calcRemainingDays(a.warrantyEndDate);
        return a.status !== '在保' || (d !== null && d <= 60);
      }).length,
    [overview?.coveredAssets]
  );

  const sectionTabs: Array<{ key: SectionFilter; label: string }> = [
    { key: 'all', label: '全部' },
    { key: 'deliveries', label: `交付 (${overview?.activeDeliveries.length || 0})` },
    { key: 'assets', label: `资产 (${overview?.coveredAssets.length || 0})` },
    { key: 'entitlements', label: `服务包 (${overview?.entitlements.length || 0})` },
    { key: 'tickets', label: `工单 (${overview?.recentTickets.length || 0})` },
  ];

  const phoneTailValid = /^\d{4}$/.test(phoneTail.trim());
  const pinValid = /^\d{6}$/.test(accessPin.trim());

  const toggleMetricFilter = (target: Exclude<SectionFilter, 'all'>) => {
    setSection((cur) => (cur === target ? 'all' : target));
  };

  return (
    <div className="relative min-h-dvh overflow-x-hidden bg-[#F7F9FC] text-slate-900">
      {/* 顶部柔和工程蓝铂背景光场 */}
      <div
        aria-hidden="true"
        className="oa-blueprint-grid pointer-events-none absolute inset-x-0 top-0 h-72 opacity-65"
      />

      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#F3F6FA]/95 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-[1160px] items-center justify-between gap-2 px-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogoLockup size="sm" />
            <span className="h-3.5 w-px shrink-0 bg-[#CBD5E1]" aria-hidden="true" />
            <span className="truncate text-xs font-medium text-slate-500">客户服务空间</span>
          </div>
          {session && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadOverview(session)}
                disabled={loading}
                title="刷新数据"
                aria-label="刷新数据"
                className="oa-btn-refresh !h-8 !w-8"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#2356D8]' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => openInquiryModal('renewal')}
                className="oa-btn-primary h-8 px-3 text-xs"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>续保 / 扩容</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                title="退出当前空间"
                className="oa-btn-ghost h-8 px-2.5 text-xs"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">退出</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[1160px] px-3.5 pb-12 pt-4 sm:px-5 sm:pt-6">
        {!session ? (
          <div className="relative flex min-h-[calc(100dvh-112px)] items-center justify-center py-4">
            <div
              aria-hidden="true"
              className="oa-ambient-a pointer-events-none absolute left-1/2 top-1/2 h-[340px] w-[340px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
              style={{
                background:
                  'radial-gradient(circle, rgba(35,86,216,0.14) 0%, rgba(14,165,233,0.05) 58%, transparent 75%)',
              }}
            />
            <motion.section
              initial={{ opacity: 0, y: 12, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.28, ease: SPACE_EASE }}
              className="relative w-full max-w-[430px] overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white/95 shadow-[0_18px_46px_-14px_rgba(15,23,42,0.10),0_2px_6px_rgba(35,86,216,0.04),inset_0_1px_0_#FFFFFF] backdrop-blur-md"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
              />
              <div className="flex items-center gap-3 border-b border-[#EDF2F7] px-5 py-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[#B6CEFE] bg-gradient-to-br from-[#F0F7FF] to-[#DBEAFE] text-[#1D4ED8] shadow-[inset_0_1px_0_#FFFFFF]">
                  <KeyRound className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-[15.5px] font-bold tracking-tight text-slate-900">
                    身份核验
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    请输入预留手机后 4 位与 6 位访问口令
                  </div>
                </div>
              </div>
              <form onSubmit={handleVerify} className="space-y-4 p-5" noValidate>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    联系人手机后 4 位
                  </label>
                  <div className="group relative">
                    <Smartphone className="oa-field-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={phoneInputRef}
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={phoneTail}
                      onChange={(e) => {
                        const next = e.target.value.replace(/\D/g, '').slice(0, 4);
                        setPhoneTail(next);
                        setVerifyError(null);
                        if (next.length === 4 && !accessPin) pinInputRef.current?.focus();
                      }}
                      placeholder="例如 6688"
                      className="oa-input h-10 pl-9 pr-9 font-mono text-sm tracking-[0.24em] tabular-nums placeholder:tracking-normal"
                    />
                    <AnimatePresence>
                      {phoneTailValid && (
                        <motion.span
                          initial={{ opacity: 0, scale: 0.7 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.7 }}
                          transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#0F8A5F]"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                    6 位访问口令
                  </label>
                  <div className="group relative">
                    <KeyRound className="oa-field-icon pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      ref={pinInputRef}
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={accessPin}
                      onChange={(e) => {
                        setAccessPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                        setVerifyError(null);
                      }}
                      placeholder="请输入 6 位数字口令"
                      className="oa-input h-10 pl-9 pr-9 font-mono text-sm tracking-[0.22em] tabular-nums placeholder:tracking-normal"
                    />
                    <AnimatePresence>
                      {pinValid && (
                        <motion.span
                          initial={{ opacity: 0, scale: 0.7 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.7 }}
                          transition={{ type: 'spring', stiffness: 520, damping: 28 }}
                          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#0F8A5F]"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {API_MODE !== 'remote' && spaceToken === 'demo-ka' && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneTail('6688');
                      setAccessPin('826419');
                      setVerifyError(null);
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-[#C7D8FE] bg-gradient-to-r from-[#F0F7FF] to-[#EEF3FF] px-3.5 py-2 text-left text-xs text-[#1D46B8] shadow-[inset_0_1px_0_#FFFFFF] transition hover:border-[#93B4FD] hover:from-[#E7F0FF] hover:to-[#E2ECFF]"
                  >
                    <span className="font-medium">快捷填入体验凭证</span>
                    <span className="font-mono font-semibold tabular-nums">6688 / 826419</span>
                  </button>
                )}

                <AnimatePresence mode="wait">
                  {verifyError && (
                    <motion.div
                      key={`verr-${verifyErrorSeq}`}
                      role="alert"
                      initial={{ opacity: 0, y: -4, x: 0 }}
                      animate={{ opacity: 1, y: 0, x: [0, -5, 5, -3, 3, 0] }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.28 }}
                      className="flex items-start gap-2 rounded-xl border border-[#F9B5C4] bg-gradient-to-r from-[#FFF5F7] to-[#FFF9FA] px-3 py-2.5 text-xs font-medium text-[#BE123C]"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{verifyError}</span>
                    </motion.div>
                  )}
                </AnimatePresence>

                <button
                  type="submit"
                  disabled={verifying}
                  className="group oa-btn-primary h-10 w-full justify-center rounded-xl text-sm"
                >
                  {verifying ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>核验中...</span>
                    </>
                  ) : (
                    <>
                      <span>进入服务空间</span>
                      <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                    </>
                  )}
                </button>
              </form>
            </motion.section>
          </div>
        ) : loading && !overview ? (
          <div className="space-y-4" aria-busy="true">
            <div className="oa-skeleton h-28 rounded-2xl border border-[#E2E8F0]" />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="oa-skeleton h-60 rounded-2xl border border-[#E2E8F0]" />
              <div className="oa-skeleton h-60 rounded-2xl border border-[#E2E8F0]" />
            </div>
          </div>
        ) : loadError || !overview ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: SPACE_EASE }}
            className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-12 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
          >
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-[#DC2626] ring-1 ring-inset ring-rose-200/80">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div className="mt-3.5 text-sm font-bold text-slate-900">服务空间加载失败</div>
            <div className="mt-1 text-xs text-slate-500">{loadError || '请稍后重试'}</div>
            <button
              type="button"
              onClick={() => void loadOverview(session)}
              className="oa-btn-ghost mt-4 h-9 px-4 text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重新加载</span>
            </button>
          </motion.div>
        ) : (
          <div className="space-y-4">
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: SPACE_EASE }}
              className="relative overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white shadow-[0_2px_8px_-2px_rgba(15,23,42,0.05),inset_0_1px_0_#FFFFFF]"
            >
              {loading && (
                <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden bg-[#EEF3FF]">
                  <div className="oa-route-bar h-full w-1/2 bg-gradient-to-r from-[#0EA5E9] via-[#2356D8] to-[#4338CA]" />
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] px-4 py-3.5 sm:px-5">
                <div className="min-w-0">
                  <div className="break-words text-[16px] font-bold tracking-tight text-slate-900 sm:text-[17px]">
                    {overview.customerName}
                  </div>
                  <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                    <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                    <span>专属服务经理：{overview.serviceManagerName || '待分配'}</span>
                  </div>
                </div>
                <div className="ax-segmented no-scrollbar max-w-full overflow-x-auto !p-1">
                  {sectionTabs.map((tab) => {
                    const active = section === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setSection(tab.key)}
                        className={`relative shrink-0 whitespace-nowrap rounded-[7px] px-2.5 py-1 text-xs transition ${
                          active
                            ? 'font-semibold text-[#1D46B8]'
                            : 'font-medium text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="client-space-section-tab"
                            transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                            className="absolute inset-0 rounded-[7px] border border-[#D4DFEE] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.08),inset_0_1px_0_#FFFFFF]"
                          />
                        )}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 可点击联动筛选的四项核心统计条 */}
              <div className="grid grid-cols-2 divide-x divide-y divide-[#EDF2F7] sm:grid-cols-4 sm:divide-y-0">
                {[
                  {
                    key: 'deliveries' as const,
                    label: '在途交付项目',
                    value: overview.activeDeliveries.length,
                    valueCls: 'text-slate-900',
                    extra: null,
                  },
                  {
                    key: 'assets' as const,
                    label: '在保资产 / 临期',
                    value: overview.coveredAssets.length,
                    valueCls: 'text-slate-900',
                    extra:
                      expiringAssetCount > 0 ? (
                        <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#D97706] ring-1 ring-inset ring-amber-200/80">
                          {expiringAssetCount} 临期
                        </span>
                      ) : null,
                  },
                  {
                    key: 'entitlements' as const,
                    label: '有效服务包',
                    value: overview.entitlements.length,
                    valueCls: 'text-[#2356D8]',
                    extra: null,
                  },
                  {
                    key: 'tickets' as const,
                    label: '近期 400 工单',
                    value: overview.recentTickets.length,
                    valueCls: 'text-slate-900',
                    extra: null,
                  },
                ].map((tile) => {
                  const active = section === tile.key;
                  return (
                    <button
                      key={tile.key}
                      type="button"
                      onClick={() => toggleMetricFilter(tile.key)}
                      className={`oa-metric-interactive relative px-4 py-3 text-left transition-colors sm:px-5 ${
                        active ? 'bg-[#EEF3FF]/45' : 'hover:bg-[#FAFBFD]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="client-space-metric-bar"
                          transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                          className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-[#2356D8]"
                        />
                      )}
                      <div className="text-[11px] font-medium text-slate-500">{tile.label}</div>
                      <div
                        className={`mt-1 flex items-baseline gap-1.5 text-xl font-bold tabular-nums ${tile.valueCls}`}
                      >
                        <span>{tile.value}</span>
                        {tile.extra}
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {(section === 'all' || section === 'deliveries') && (
                <motion.section
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: SPACE_EASE }}
                  className={`overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${
                    section === 'deliveries' ? 'lg:col-span-12' : 'lg:col-span-7'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD]/80 px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <PackageCheck className="h-4 w-4 text-[#2356D8]" />
                      <span>在途交付里程碑</span>
                    </div>
                    <span className="text-xs text-slate-400 tabular-nums">
                      {overview.activeDeliveries.length} 项
                    </span>
                  </div>
                  {overview.activeDeliveries.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-400">
                      暂无在途交付项目
                    </div>
                  ) : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {overview.activeDeliveries.map((dlv) => (
                        <div
                          key={dlv.id}
                          className="space-y-2.5 px-4 py-3.5 transition-colors hover:bg-[#FAFBFD] sm:px-5"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="break-words text-sm font-semibold text-slate-900">
                                {dlv.projectName}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500">
                                <span>当前阶段：{dlv.currentStage}</span>
                                {dlv.projectManagerName && (
                                  <span>交付经理：{dlv.projectManagerName}</span>
                                )}
                                {dlv.targetDate && (
                                  <span className="tabular-nums">计划完成：{dlv.targetDate}</span>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {dlv.vendor && isKnownVendor(dlv.vendor) && (
                                <VendorLogo brand={dlv.vendor} size="xs" variant="pill" />
                              )}
                              <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-xs font-bold text-[#2356D8] ring-1 ring-inset ring-[#C7D8FE]/70 tabular-nums">
                                {dlv.progressPct}%
                              </span>
                            </div>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${dlv.progressPct}%` }}
                              transition={{ duration: 0.48, ease: SPACE_EASE }}
                              className="h-full rounded-full bg-gradient-to-r from-[#0EA5E9] to-[#2356D8]"
                            />
                          </div>
                          {dlv.milestones && dlv.milestones.length > 0 && (
                            <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2">
                              {dlv.milestones.map((ms, idx) => (
                                <div
                                  key={`${dlv.id}-ms-${idx}`}
                                  className="flex items-center gap-1.5 text-xs text-slate-600"
                                >
                                  {ms.done ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" />
                                  ) : (
                                    <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                                  )}
                                  <span className="min-w-0 truncate">{ms.label}</span>
                                  {ms.completedAt && (
                                    <span className="ml-auto shrink-0 font-mono text-[10.5px] text-slate-400 tabular-nums">
                                      {ms.completedAt}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </motion.section>
              )}

              {(section === 'all' || section === 'entitlements') && (
                <motion.section
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: 0.03, ease: SPACE_EASE }}
                  className={`overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${
                    section === 'entitlements' ? 'lg:col-span-12' : 'lg:col-span-5'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD]/80 px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Layers className="h-4 w-4 text-[#0F8A5F]" />
                      <span>托管服务包余量</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openInquiryModal('expansion')}
                      className="oa-rk oa-rk-detail !h-[26px] !px-2.5 !text-[11.5px]"
                    >
                      <span>申请扩容</span>
                    </button>
                  </div>
                  {overview.entitlements.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-400">
                      暂无生效中的服务包权益
                    </div>
                  ) : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {overview.entitlements.map((ent) => {
                        const ratio =
                          ent.totalQuota > 0
                            ? Math.round((ent.remainingQuota / ent.totalQuota) * 100)
                            : 0;
                        const low = ratio <= 25;
                        return (
                          <div
                            key={ent.id}
                            className="space-y-2 px-4 py-3.5 transition-colors hover:bg-[#FAFBFD] sm:px-5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="break-words text-xs font-semibold text-slate-900">
                                  {ent.packageName}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500">
                                  {ent.serviceType} · 有效期至{' '}
                                  <span className="tabular-nums">{ent.validUntil}</span>
                                </div>
                              </div>
                              <div className="shrink-0 text-right tabular-nums">
                                <span
                                  className={`text-sm font-bold ${
                                    low ? 'text-[#D97706]' : 'text-[#0F8A5F]'
                                  }`}
                                >
                                  余 {ent.remainingQuota}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  /{ent.totalQuota} {ent.unit}
                                </span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2F7]">
                              <motion.div
                                initial={{ width: 0 }}
                                animate={{ width: `${Math.max(4, ratio)}%` }}
                                transition={{ duration: 0.45, ease: SPACE_EASE }}
                                className={`h-full rounded-full ${
                                  low ? 'bg-[#D97706]' : 'bg-[#0F8A5F]'
                                }`}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.section>
              )}

              {(section === 'all' || section === 'assets') && (
                <motion.section
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: 0.05, ease: SPACE_EASE }}
                  className={`overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${
                    section === 'assets' ? 'lg:col-span-12' : 'lg:col-span-7'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD]/80 px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Server className="h-4 w-4 text-[#0E7490]" />
                      <span>在保资产与维保日历</span>
                    </div>
                    <span className="text-xs text-slate-400 tabular-nums">
                      共 {overview.coveredAssets.length} 台套
                    </span>
                  </div>
                  {overview.coveredAssets.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-400">
                      暂无登记在保资产
                    </div>
                  ) : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {overview.coveredAssets.map((asset) => {
                        const badge = assetStatusBadge(asset);
                        return (
                          <div
                            key={asset.id}
                            className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 transition-colors hover:bg-[#FAFBFD] sm:px-5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                {asset.brand && isKnownVendor(asset.brand) && (
                                  <VendorLogo brand={asset.brand} size="xs" variant="pill" />
                                )}
                                <span className="break-words text-xs font-semibold text-slate-900">
                                  {asset.name}
                                </span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                                {asset.model && <span className="font-mono">{asset.model}</span>}
                                {asset.snCode && (
                                  <span className="break-all font-mono tabular-nums">
                                    SN {asset.snCode}
                                  </span>
                                )}
                                {asset.location && <span>{asset.location}</span>}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2.5">
                              <div className="text-right">
                                <div className="flex items-center justify-end gap-1 font-mono text-[11px] text-slate-600 tabular-nums">
                                  <CalendarClock className="h-3 w-3 text-slate-400" />
                                  {asset.warrantyEndDate}
                                </div>
                                <span
                                  className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset tabular-nums ${badge.cls}`}
                                >
                                  {badge.text}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => openInquiryModal('renewal', asset.id)}
                                className="oa-rk oa-rk-detail !h-[26px] !px-2.5 !text-[11px]"
                              >
                                <span>续保</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.section>
              )}

              {(section === 'all' || section === 'tickets') && (
                <motion.section
                  layout="position"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, delay: 0.07, ease: SPACE_EASE }}
                  className={`overflow-hidden rounded-2xl border border-[#DCE4F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${
                    section === 'tickets' ? 'lg:col-span-12' : 'lg:col-span-5'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] bg-[#FAFBFD]/80 px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <Headphones className="h-4 w-4 text-[#2356D8]" />
                      <span>400 工单轨迹</span>
                    </div>
                    <span className="text-xs text-slate-400 tabular-nums">
                      近 {overview.recentTickets.length} 单
                    </span>
                  </div>
                  {overview.recentTickets.length === 0 ? (
                    <div className="px-5 py-8 text-center text-xs text-slate-400">
                      近期暂无服务工单记录
                    </div>
                  ) : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {overview.recentTickets.map((tk) => (
                        <div
                          key={tk.id}
                          className="space-y-1 px-4 py-3 transition-colors hover:bg-[#FAFBFD] sm:px-5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="break-words text-xs font-semibold text-slate-900">
                              {tk.title}
                            </span>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${ticketStatusCls(
                                tk.status
                              )}`}
                            >
                              {tk.status}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span className="font-mono tabular-nums">{tk.ticketNo}</span>
                            <span className="tabular-nums">
                              {tk.engineerName ? `${tk.engineerName} · ` : ''}
                              {tk.updatedAt.slice(0, 16).replace('T', ' ')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.section>
              )}
            </div>
          </div>
        )}
      </main>

      <AnimatePresence>
        {inquiryOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
            onClick={() => setInquiryOpen(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="申请续保或扩容询价"
              initial={{ opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 440, damping: 36 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-[480px] overflow-hidden rounded-t-2xl border border-[#DCE3EE] bg-white shadow-[0_24px_64px_rgba(15,23,42,0.18)] sm:rounded-2xl"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-[#0EA5E9] via-[#2563EB] to-[#4F46E5]"
              />
              <div className="flex justify-center pb-0.5 pt-2.5 sm:hidden" aria-hidden="true">
                <span className="h-1 w-10 rounded-full bg-slate-300/85" />
              </div>
              <div className="flex items-center justify-between border-b border-[#EDF2F7] px-5 py-3.5">
                <span className="text-sm font-bold text-slate-900">申请续保 / 扩容询价</span>
                <button
                  type="button"
                  onClick={() => setInquiryOpen(false)}
                  aria-label="关闭"
                  className="oa-close-key !h-7 !w-7"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {inquiryReceipt ? (
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.22, ease: SPACE_EASE }}
                  className="space-y-3.5 p-6 text-center"
                >
                  <div className="relative mx-auto flex h-14 w-14 items-center justify-center">
                    <span
                      aria-hidden="true"
                      className="oa-pulse-ring pointer-events-none absolute inset-0 rounded-full bg-emerald-400/25"
                    />
                    <span className="relative z-10 flex h-11 w-11 items-center justify-center rounded-full bg-[#0F8A5F] text-white shadow-[0_6px_16px_-4px_rgba(15,138,95,0.40)]">
                      <CheckCircle2 className="h-5 w-5" />
                    </span>
                  </div>
                  <div className="text-[15px] font-bold text-slate-900">
                    需求已直达专属客户经理
                  </div>
                  <div className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-3 py-1.5 font-mono text-xs text-slate-600 tabular-nums">
                    <span>受理编号：{inquiryReceipt.inquiryId}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyInquiryId(inquiryReceipt.inquiryId)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#DCE4F0] bg-white px-1.5 py-0.5 font-sans text-[11px] font-medium text-slate-600 transition hover:border-[#93B4FD] hover:text-[#2356D8]"
                    >
                      {copiedInquiryId ? (
                        <>
                          <Check className="h-3 w-3 text-[#0F8A5F]" />
                          <span className="text-[#0F8A5F]">已复制</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>复制</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setInquiryReceipt(null)}
                      className="oa-btn-ghost h-9 px-4 text-xs"
                    >
                      继续提交
                    </button>
                    <button
                      type="button"
                      onClick={() => setInquiryOpen(false)}
                      className="oa-btn-brand h-9 px-5 text-xs"
                    >
                      完成
                    </button>
                  </div>
                </motion.div>
              ) : (
                <form onSubmit={handleSubmitInquiry} className="space-y-3.5 p-5" noValidate>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      需求类型
                    </label>
                    <div className="ax-segmented grid w-full grid-cols-3 gap-1 !rounded-[10px] !p-1">
                      {INQUIRY_OPTIONS.map((opt) => {
                        const active = inquiryType === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setInquiryType(opt.value)}
                            className={`relative rounded-[7px] py-1.5 text-xs transition ${
                              active
                                ? 'font-semibold text-[#1D46B8]'
                                : 'font-medium text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="client-space-inquiry-type"
                                transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                                className="absolute inset-0 rounded-[7px] border border-[#D4DFEE] bg-white shadow-xs"
                              />
                            )}
                            <span className="relative z-10">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  {overview && overview.coveredAssets.length > 0 && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        关联在保资产（可选）
                      </label>
                      <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-2">
                        {overview.coveredAssets.map((a) => (
                          <label
                            key={a.id}
                            className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-slate-700 transition hover:bg-white"
                          >
                            <input
                              type="checkbox"
                              checked={selectedAssetIds.includes(a.id)}
                              onChange={() =>
                                setSelectedAssetIds((prev) =>
                                  prev.includes(a.id)
                                    ? prev.filter((id) => id !== a.id)
                                    : [...prev, a.id]
                                )
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8]"
                            />
                            <span className="min-w-0 truncate">{a.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      联系人姓名 *
                    </label>
                    <input
                      type="text"
                      value={contactName}
                      onChange={(e) => {
                        setContactName(e.target.value);
                        setInquiryError(null);
                      }}
                      placeholder="请输入您的姓名"
                      className="oa-input h-9 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      需求说明 *
                    </label>
                    <textarea
                      rows={3}
                      value={requirementNote}
                      onChange={(e) => {
                        setRequirementNote(e.target.value);
                        setInquiryError(null);
                      }}
                      placeholder="例如：防火墙续保 1 年，另需增购 200 点终端授权"
                      className="oa-input text-xs leading-relaxed"
                    />
                  </div>
                  {inquiryError && (
                    <div className="rounded-lg border border-[#F9B5C4] bg-[#FFF5F7] px-3 py-2 text-xs font-medium text-[#BE123C]">
                      {inquiryError}
                    </div>
                  )}
                  <div className="oa-safe-bottom flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setInquiryOpen(false)}
                      className="oa-btn-ghost h-9 px-4 text-xs"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      disabled={submittingInquiry}
                      className="oa-btn-brand h-9 px-4 text-xs"
                    >
                      {submittingInquiry ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>{submittingInquiry ? '提交中...' : '提交询价'}</span>
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default ClientServiceSpacePage;
