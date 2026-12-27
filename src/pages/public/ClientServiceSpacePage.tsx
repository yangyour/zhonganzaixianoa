import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, CalendarClock, CheckCircle2, Clock, Headphones, KeyRound, Layers,
  Loader2, LogOut, PackageCheck, RefreshCw, Send, Server, ShieldCheck, Sparkles, UserCheck, X,
} from 'lucide-react';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { API_MODE } from '@/services/http';
import {
  clearClientSpaceSession, getClientSpaceOverview, getClientSpaceSession, saveClientSpaceSession,
  submitClientSpaceInquiry, verifyClientSpaceAccess, type ClientSpaceAssetItem,
  type ClientSpaceInquiryType, type ClientSpaceOverview, type ClientSpaceSession,
  type SubmitClientSpaceInquiryResult,
} from '@/services/api/clientSpace.api';

interface ClientServiceSpacePageProps { spaceToken?: string; }
type SectionFilter = 'all' | 'deliveries' | 'assets' | 'entitlements' | 'tickets';

const INQUIRY_OPTIONS: Array<{ value: ClientSpaceInquiryType; label: string }> = [
  { value: 'renewal', label: '维保续保' },
  { value: 'expansion', label: '扩容增购' },
  { value: 'new_service', label: '新增服务' },
];

function calcRemainingDays(dateStr: string): number | null {
  const target = new Date(dateStr);
  return Number.isNaN(target.getTime()) ? null : Math.ceil((target.getTime() - Date.now()) / 86400000);
}

function assetStatusBadge(asset: ClientSpaceAssetItem): { text: string; cls: string } {
  const days = calcRemainingDays(asset.warrantyEndDate);
  if (asset.status === '已过保' || (days !== null && days < 0)) return { text: '已过保', cls: 'bg-rose-50 text-[#DC2626] ring-rose-200' };
  if (asset.status === '临期' || (days !== null && days <= 60)) return { text: days !== null ? `余 ${days} 天` : '即将到期', cls: 'bg-amber-50 text-[#B45309] ring-amber-200' };
  return { text: '在保正常', cls: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200' };
}

function ticketStatusCls(status: string): string {
  if (status.includes('完成') || status.includes('关闭')) return 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200';
  if (status.includes('处理') || status.includes('排查')) return 'bg-[#EEF3FF] text-[#2356D8] ring-[#C7D8FE]';
  return 'bg-amber-50 text-[#B45309] ring-amber-200';
}

export const ClientServiceSpacePage: React.FC<ClientServiceSpacePageProps> = ({ spaceToken: propToken }) => {
  const params = useParams<{ spaceToken?: string }>();
  const spaceToken = propToken || params.spaceToken || 'demo-ka';

  const [session, setSession] = useState<ClientSpaceSession | null>(() => getClientSpaceSession(spaceToken));
  const [phoneTail, setPhoneTail] = useState('');
  const [accessPin, setAccessPin] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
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

  useEffect(() => {
    setSession(getClientSpaceSession(spaceToken));
    setVerifyError(null);
  }, [spaceToken]);

  const loadOverview = useCallback(async (activeSession: ClientSpaceSession, signal?: AbortSignal) => {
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
      } else {
        setLoadError(msg);
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [spaceToken]);

  useEffect(() => {
    if (!session) { setOverview(null); return; }
    const controller = new AbortController();
    void loadOverview(session, controller.signal);
    return () => controller.abort();
  }, [session, loadOverview]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (verifying) return;
    if (!/^\d{4}$/.test(phoneTail.trim())) { setVerifyError('请输入联系人手机后 4 位数字'); return; }
    if (!/^\d{6}$/.test(accessPin.trim())) { setVerifyError('请输入 6 位数字访问口令'); return; }
    setVerifying(true);
    setVerifyError(null);
    try {
      const nextSession = await verifyClientSpaceAccess(spaceToken, { phoneTail: phoneTail.trim(), accessPin: accessPin.trim() });
      saveClientSpaceSession(spaceToken, nextSession);
      setSession(nextSession);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : '身份验证失败，请核对后重试');
    } finally {
      setVerifying(false);
    }
  };

  const handleLogout = () => {
    clearClientSpaceSession(spaceToken);
    setSession(null); setOverview(null); setPhoneTail(''); setAccessPin('');
  };

  const openInquiryModal = (type: ClientSpaceInquiryType, presetAssetId?: string) => {
    setInquiryType(type); setSelectedAssetIds(presetAssetId ? [presetAssetId] : []);
    setInquiryError(null); setInquiryReceipt(null); setInquiryOpen(true);
  };

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || submittingInquiry) return;
    if (!contactName.trim()) { setInquiryError('请填写联系人姓名'); return; }
    if (!requirementNote.trim()) { setInquiryError('请简述续保或扩容需求'); return; }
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
    () => (overview?.coveredAssets || []).filter((a) => { const d = calcRemainingDays(a.warrantyEndDate); return a.status !== '在保' || (d !== null && d <= 60); }).length,
    [overview?.coveredAssets]
  );
  const totalRemainingQuota = useMemo(
    () => (overview?.entitlements || []).reduce((sum, item) => sum + item.remainingQuota, 0),
    [overview?.entitlements]
  );

  const sectionTabs: Array<{ key: SectionFilter; label: string }> = [
    { key: 'all', label: '全部' },
    { key: 'deliveries', label: `交付 (${overview?.activeDeliveries.length || 0})` },
    { key: 'assets', label: `资产 (${overview?.coveredAssets.length || 0})` },
    { key: 'entitlements', label: `服务包 (${overview?.entitlements.length || 0})` },
    { key: 'tickets', label: `工单 (${overview?.recentTickets.length || 0})` },
  ];

  return (
    <div className="min-h-dvh overflow-x-hidden bg-[#F7F9FC] text-slate-900">
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-[#F3F6FA]/95 backdrop-blur-md">
        <div className="mx-auto flex h-12 max-w-[1160px] items-center justify-between gap-2 px-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#2356D8] to-[#1B44B0] text-white shadow-[0_2px_6px_rgba(35,86,216,0.28)]">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span className="truncate text-[14px] font-bold tracking-tight text-slate-900">智企协同</span>
            <span className="h-3.5 w-px shrink-0 bg-[#CBD5E1]" aria-hidden="true" />
            <span className="truncate text-xs font-medium text-slate-500">客户服务空间</span>
          </div>
          {session && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" onClick={() => openInquiryModal('renewal')} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#2356D8] px-3 text-xs font-semibold text-white transition hover:bg-[#1B44B0] active:scale-[0.98]">
                <Sparkles className="h-3.5 w-3.5" /><span>续保 / 扩容</span>
              </button>
              <button type="button" onClick={handleLogout} title="退出当前空间" className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs font-medium text-slate-600 transition hover:border-slate-400 hover:text-slate-900">
                <LogOut className="h-3.5 w-3.5" /><span className="hidden sm:inline">退出</span>
              </button>
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-[1160px] px-3.5 pb-12 pt-4 sm:px-5 sm:pt-6">
        {!session ? (
          <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="mx-auto mt-6 max-w-[430px] overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_6px_24px_rgba(15,23,42,0.05)]">
            <div className="flex items-center gap-2.5 border-b border-[#EDF2F7] px-5 py-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FF] text-[#2356D8]"><KeyRound className="h-4.5 w-4.5" /></span>
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-slate-900">身份核验</div>
                <div className="mt-0.5 text-xs text-slate-500">请输入预留手机后 4 位与 6 位访问口令</div>
              </div>
            </div>
            <form onSubmit={handleVerify} className="space-y-4 p-5" noValidate>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">联系人手机后 4 位</label>
                <input type="text" inputMode="numeric" maxLength={4} value={phoneTail} onChange={(e) => { setPhoneTail(e.target.value.replace(/\D/g, '').slice(0, 4)); setVerifyError(null); }} placeholder="例如 6688" className="h-10 w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 font-mono text-sm tracking-widest text-slate-900 tabular-nums outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/20" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">6 位访问口令</label>
                <input type="text" inputMode="numeric" maxLength={6} value={accessPin} onChange={(e) => { setAccessPin(e.target.value.replace(/\D/g, '').slice(0, 6)); setVerifyError(null); }} placeholder="请输入 6 位数字口令" className="h-10 w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 font-mono text-sm tracking-widest text-slate-900 tabular-nums outline-none transition focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/20" />
              </div>
              {API_MODE !== 'remote' && spaceToken === 'demo-ka' && (
                <button type="button" onClick={() => { setPhoneTail('6688'); setAccessPin('826419'); setVerifyError(null); }} className="flex w-full items-center justify-between rounded-xl border border-[#C7D8FE] bg-[#EEF3FF] px-3 py-2 text-left text-xs text-[#1D46B8] transition hover:bg-[#E2ECFF]">
                  <span>快捷填入体验凭证</span>
                  <span className="font-mono font-semibold tabular-nums">6688 / 826419</span>
                </button>
              )}
              {verifyError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-[#DC2626]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{verifyError}</span>
                </div>
              )}
              <button type="submit" disabled={verifying} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#2356D8] text-sm font-semibold text-white transition hover:bg-[#1B44B0] active:scale-[0.99] disabled:opacity-60">
                {verifying && <Loader2 className="h-4 w-4 animate-spin" />}{verifying ? '核验中...' : '进入服务空间'}
              </button>
            </form>
          </motion.section>
        ) : loading && !overview ? (
          <div className="space-y-4">
            <div className="h-24 animate-pulse rounded-2xl border border-[#E2E8F0] bg-white" />
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="h-60 animate-pulse rounded-2xl border border-[#E2E8F0] bg-white" />
              <div className="h-60 animate-pulse rounded-2xl border border-[#E2E8F0] bg-white" />
            </div>
          </div>
        ) : loadError || !overview ? (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white px-5 py-12 text-center">
            <AlertTriangle className="mx-auto h-7 w-7 text-[#DC2626]" />
            <div className="mt-3 text-sm font-bold text-slate-900">服务空间加载失败</div>
            <div className="mt-1 text-xs text-slate-500">{loadError || '请稍后重试'}</div>
            <button type="button" onClick={() => void loadOverview(session)} className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-[#F7F9FC]">
              <RefreshCw className="h-3.5 w-3.5" />重新加载
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF2F7] px-4 py-3.5 sm:px-5">
                <div className="min-w-0">
                  <div className="break-words text-[16px] font-bold text-slate-900 sm:text-[17px]">{overview.customerName}</div>
                  <div className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                    <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />专属服务经理：{overview.serviceManagerName || '待分配'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {sectionTabs.map((tab) => (
                    <button key={tab.key} type="button" onClick={() => setSection(tab.key)} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${section === tab.key ? 'bg-[#EEF3FF] text-[#2356D8] ring-1 ring-[#C7D8FE]' : 'text-slate-600 hover:bg-[#F3F6FA] hover:text-slate-900'}`}>
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 divide-x divide-y divide-[#EDF2F7] sm:grid-cols-4 sm:divide-y-0">
                <div className="px-4 py-3 sm:px-5"><div className="text-[11px] font-medium text-slate-500">在途交付项目</div><div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{overview.activeDeliveries.length}</div></div>
                <div className="px-4 py-3 sm:px-5"><div className="text-[11px] font-medium text-slate-500">在保资产 / 临期</div><div className="mt-1 flex items-baseline gap-1.5 text-xl font-bold text-slate-900 tabular-nums"><span>{overview.coveredAssets.length}</span>{expiringAssetCount > 0 && <span className="text-xs font-semibold text-[#D97706]">{expiringAssetCount} 临期</span>}</div></div>
                <div className="px-4 py-3 sm:px-5"><div className="text-[11px] font-medium text-slate-500">服务包余量合计</div><div className="mt-1 text-xl font-bold text-[#2356D8] tabular-nums">{totalRemainingQuota}</div></div>
                <div className="px-4 py-3 sm:px-5"><div className="text-[11px] font-medium text-slate-500">近期 400 工单</div><div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{overview.recentTickets.length}</div></div>
              </div>
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {(section === 'all' || section === 'deliveries') && (
                <section className={`overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${section === 'deliveries' ? 'lg:col-span-12' : 'lg:col-span-7'}`}>
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><PackageCheck className="h-4 w-4 text-[#2356D8]" /><span>在途交付里程碑</span></div>
                    <span className="text-xs text-slate-400 tabular-nums">{overview.activeDeliveries.length} 项</span>
                  </div>
                  {overview.activeDeliveries.length === 0 ? <div className="px-5 py-8 text-center text-xs text-slate-400">暂无在途交付项目</div> : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {overview.activeDeliveries.map((dlv) => (
                        <div key={dlv.id} className="space-y-2.5 px-4 py-3.5 sm:px-5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="break-words text-sm font-semibold text-slate-900">{dlv.projectName}</div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500">
                                <span>当前阶段：{dlv.currentStage}</span><span>交付经理：{dlv.projectManagerName}</span>
                                {dlv.targetDate && <span className="tabular-nums">计划完成：{dlv.targetDate}</span>}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {dlv.vendor && isKnownVendor(dlv.vendor) && <VendorLogo brand={dlv.vendor} size="xs" variant="pill" />}
                              <span className="rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-xs font-bold text-[#2356D8] tabular-nums">{dlv.progressPct}%</span>
                            </div>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#2356D8] transition-all" style={{ width: `${dlv.progressPct}%` }} /></div>
                          {dlv.milestones && dlv.milestones.length > 0 && (
                            <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-2">
                              {dlv.milestones.map((ms, idx) => (
                                <div key={`${dlv.id}-ms-${idx}`} className="flex items-center gap-1.5 text-xs text-slate-600">
                                  {ms.done ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A5F]" /> : <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                                  <span className="min-w-0 truncate">{ms.label}</span>
                                  {ms.completedAt && <span className="ml-auto shrink-0 font-mono text-[10.5px] text-slate-400 tabular-nums">{ms.completedAt}</span>}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {(section === 'all' || section === 'entitlements') && (
                <section className={`overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${section === 'entitlements' ? 'lg:col-span-12' : 'lg:col-span-5'}`}>
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><Layers className="h-4 w-4 text-[#0F8A5F]" /><span>托管服务包余量</span></div>
                    <button type="button" onClick={() => openInquiryModal('expansion')} className="text-xs font-semibold text-[#2356D8] hover:text-[#1B44B0]">申请扩容</button>
                  </div>
                  {overview.entitlements.length === 0 ? <div className="px-5 py-8 text-center text-xs text-slate-400">暂无生效中的服务包权益</div> : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {overview.entitlements.map((ent) => {
                        const ratio = ent.totalQuota > 0 ? Math.round((ent.remainingQuota / ent.totalQuota) * 100) : 0;
                        const low = ratio <= 25;
                        return (
                          <div key={ent.id} className="space-y-2 px-4 py-3.5 sm:px-5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="break-words text-xs font-semibold text-slate-900">{ent.packageName}</div>
                                <div className="mt-0.5 text-[11px] text-slate-500">{ent.serviceType} · 有效期至 <span className="tabular-nums">{ent.validUntil}</span></div>
                              </div>
                              <div className="shrink-0 text-right tabular-nums">
                                <span className={`text-sm font-bold ${low ? 'text-[#D97706]' : 'text-[#0F8A5F]'}`}>余 {ent.remainingQuota}</span>
                                <span className="text-[11px] text-slate-400">/{ent.totalQuota} {ent.unit}</span>
                              </div>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${low ? 'bg-[#D97706]' : 'bg-[#0F8A5F]'}`} style={{ width: `${Math.max(4, ratio)}%` }} /></div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {(section === 'all' || section === 'assets') && (
                <section className={`overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${section === 'assets' ? 'lg:col-span-12' : 'lg:col-span-7'}`}>
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><Server className="h-4 w-4 text-[#0E7490]" /><span>在保资产与维保日历</span></div>
                    <span className="text-xs text-slate-400 tabular-nums">共 {overview.coveredAssets.length} 台套</span>
                  </div>
                  {overview.coveredAssets.length === 0 ? <div className="px-5 py-8 text-center text-xs text-slate-400">暂无登记在保资产</div> : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {overview.coveredAssets.map((asset) => {
                        const badge = assetStatusBadge(asset);
                        return (
                          <div key={asset.id} className="flex flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:px-5">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                {asset.brand && isKnownVendor(asset.brand) && <VendorLogo brand={asset.brand} size="xs" variant="pill" />}
                                <span className="break-words text-xs font-semibold text-slate-900">{asset.name}</span>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                                {asset.model && <span className="font-mono">{asset.model}</span>}
                                {asset.snCode && <span className="break-all font-mono tabular-nums">SN {asset.snCode}</span>}
                                {asset.location && <span>{asset.location}</span>}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <div className="text-right">
                                <div className="flex items-center justify-end gap-1 font-mono text-[11px] text-slate-600 tabular-nums"><CalendarClock className="h-3 w-3 text-slate-400" />{asset.warrantyEndDate}</div>
                                <span className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset tabular-nums ${badge.cls}`}>{badge.text}</span>
                              </div>
                              <button type="button" onClick={() => openInquiryModal('renewal', asset.id)} className="rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 text-[11px] font-semibold text-[#2356D8] transition hover:bg-[#DCE7FE]">续保</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {(section === 'all' || section === 'tickets') && (
                <section className={`overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${section === 'tickets' ? 'lg:col-span-12' : 'lg:col-span-5'}`}>
                  <div className="flex items-center justify-between border-b border-[#EDF2F7] px-4 py-3 sm:px-5">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900"><Headphones className="h-4 w-4 text-[#2356D8]" /><span>400 工单轨迹</span></div>
                    <span className="text-xs text-slate-400 tabular-nums">近 {overview.recentTickets.length} 单</span>
                  </div>
                  {overview.recentTickets.length === 0 ? <div className="px-5 py-8 text-center text-xs text-slate-400">近期暂无服务工单记录</div> : (
                    <div className="divide-y divide-[#EDF2F7]">
                      {overview.recentTickets.map((tk) => (
                        <div key={tk.id} className="space-y-1 px-4 py-3 sm:px-5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="break-words text-xs font-semibold text-slate-900">{tk.title}</span>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${ticketStatusCls(tk.status)}`}>{tk.status}</span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span className="font-mono tabular-nums">{tk.ticketNo}</span>
                            <span className="tabular-nums">{tk.engineerName ? `${tk.engineerName} · ` : ''}{tk.updatedAt}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
        )}
      </main>

      <AnimatePresence>
        {inquiryOpen && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={() => setInquiryOpen(false)}>
            <motion.div initial={{ opacity: 0, y: 20, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }} onClick={(e) => e.stopPropagation()} className="w-full max-w-[480px] overflow-hidden rounded-t-2xl border border-[#E2E8F0] bg-white shadow-xl sm:rounded-2xl">
              <div className="flex items-center justify-between border-b border-[#EDF2F7] px-5 py-3.5">
                <span className="text-sm font-bold text-slate-900">申请续保 / 扩容询价</span>
                <button type="button" onClick={() => setInquiryOpen(false)} aria-label="关闭" className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" /></button>
              </div>
              {inquiryReceipt ? (
                <div className="space-y-3 p-5 text-center">
                  <CheckCircle2 className="mx-auto h-10 w-10 text-[#0F8A5F]" />
                  <div className="text-sm font-bold text-slate-900">需求已直达专属客户经理</div>
                  <div className="font-mono text-xs text-slate-500 tabular-nums">受理编号：{inquiryReceipt.inquiryId}</div>
                  <button type="button" onClick={() => setInquiryOpen(false)} className="mt-2 inline-flex h-9 items-center justify-center rounded-xl bg-[#2356D8] px-5 text-xs font-semibold text-white hover:bg-[#1B44B0]">完成</button>
                </div>
              ) : (
                <form onSubmit={handleSubmitInquiry} className="space-y-3.5 p-5" noValidate>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">需求类型</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {INQUIRY_OPTIONS.map((opt) => (
                        <button key={opt.value} type="button" onClick={() => setInquiryType(opt.value)} className={`rounded-lg border py-2 text-xs font-semibold transition ${inquiryType === opt.value ? 'border-[#2356D8] bg-[#EEF3FF] text-[#2356D8]' : 'border-[#E2E8F0] bg-white text-slate-600 hover:bg-[#F7F9FC]'}`}>{opt.label}</button>
                      ))}
                    </div>
                  </div>
                  {overview && overview.coveredAssets.length > 0 && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">关联在保资产（可选）</label>
                      <div className="max-h-28 space-y-1 overflow-y-auto rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-2">
                        {overview.coveredAssets.map((a) => (
                          <label key={a.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-slate-700 hover:bg-white">
                            <input type="checkbox" checked={selectedAssetIds.includes(a.id)} onChange={() => setSelectedAssetIds((prev) => prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id])} className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8]" />
                            <span className="min-w-0 truncate">{a.name}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">联系人姓名 *</label>
                    <input type="text" value={contactName} onChange={(e) => { setContactName(e.target.value); setInquiryError(null); }} placeholder="请输入您的姓名" className="h-9 w-full rounded-xl border border-[#CBD5E1] px-3 text-xs text-slate-900 outline-none focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/20" />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">需求说明 *</label>
                    <textarea rows={3} value={requirementNote} onChange={(e) => { setRequirementNote(e.target.value); setInquiryError(null); }} placeholder="例如：防火墙续保 1 年，另需增购 200 点终端授权" className="w-full rounded-xl border border-[#CBD5E1] px-3 py-2 text-xs text-slate-900 outline-none focus:border-[#2356D8] focus:ring-2 focus:ring-[#2356D8]/20" />
                  </div>
                  {inquiryError && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-[#DC2626]">{inquiryError}</div>}
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button type="button" onClick={() => setInquiryOpen(false)} className="h-9 rounded-xl border border-[#CBD5E1] bg-white px-4 text-xs font-semibold text-slate-600 hover:bg-[#F7F9FC]">取消</button>
                    <button type="submit" disabled={submittingInquiry} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#2356D8] px-4 text-xs font-semibold text-white hover:bg-[#1B44B0] disabled:opacity-60">
                      {submittingInquiry ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}{submittingInquiry ? '提交中...' : '提交询价'}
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
