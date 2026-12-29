import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { InputNumber, Select } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Edit3,
  MessageSquarePlus,
  PanelRightClose,
  PanelRightOpen,
  ArrowUpRight,
  RefreshCw,
  Send,
  Star,
  Users,
  Waves,
  Wrench,
} from 'lucide-react';
import { Drawer } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { SegmentedTabs } from '@/components/ui/StripeKit';
import { CodeChip } from '@/components/ui/TableKit';
import { ChannelRelatedCustomersTab } from './ChannelRelatedCustomersTab';
import {
  ChannelBriefingsTab,
  ChannelDomainTabView,
  ChannelMainInfoPanel,
  ChannelSalesContractsTab,
  type MainSubTabKey,
} from './Channel360TabPanels';
import {
  assetChannelApi,
  type Channel360DetailResult,
  type ChannelBriefingRecord,
  type ChannelCustomDictBundle,
  type ChannelCustomerContractRecord,
  type ChannelTabItemRecord,
  type ChannelTabKey,
} from '@/services/api/assetChannel.api';

type MainTabId =
  | 'main'
  | 'briefings'
  | 'customers'
  | 'opportunities'
  | 'renewals'
  | 'loans'
  | 'contracts'
  | 'deliveries'
  | 'supports';

interface Channel360DrawerProps {
  partnerId: string | null;
  reloadKey?: number;
  dicts: ChannelCustomDictBundle;
  onClose: () => void;
  onUpdated: () => void;
  onMoveToSea: (partnerId: string, isPublicSea: boolean) => void;
  canManage: boolean;
  canUnmaskPhone: boolean;
  operatorName: string;
  onToast: (msg: string, type?: 'success' | 'warning' | 'info' | 'error') => void;
}

function moveTabFocus(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
  const index = buttons.findIndex((button) => button === event.target);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
    : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
  buttons[next].focus({ preventScroll: true });
  buttons[next].click();
}

export const Channel360Drawer: React.FC<Channel360DrawerProps> = ({
  partnerId,
  reloadKey = 0,
  dicts,
  onClose,
  onUpdated,
  onMoveToSea,
  canManage,
  canUnmaskPhone,
  operatorName,
  onToast,
}) => {
  const navigate = useNavigate();
  const [periodType, setPeriodType] = useState<'YEAR' | 'QUARTER' | 'MONTH'>('YEAR');
  const [briefOpen, setBriefOpen] = useState(true);
  const [activityOpen, setActivityOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<MainTabId>('main');
  const [mainSubTab, setMainSubTab] = useState<MainSubTabKey>('profile');

  const [detail, setDetail] = useState<Channel360DetailResult | null>(null);
  const [loading360, setLoading360] = useState(false);
  const [briefings, setBriefings] = useState<ChannelBriefingRecord[]>([]);
  const [contracts, setContracts] = useState<ChannelCustomerContractRecord[]>([]);
  const [tabItems, setTabItems] = useState<ChannelTabItemRecord[]>([]);

  const [remarkInput, setRemarkInput] = useState('');
  const [submittingRemark, setSubmittingRemark] = useState(false);
  const remarkInputRef = useRef<HTMLTextAreaElement>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editStage, setEditStage] = useState('');
  const [editLevel, setEditLevel] = useState('');
  const [editTierGroup, setEditTierGroup] = useState('');
  const [editScale, setEditScale] = useState('');
  const [editUpstream, setEditUpstream] = useState('');
  const [editMainBiz, setEditMainBiz] = useState('');

  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchTitle, setDispatchTitle] = useState('');
  const [dispatchCustomer, setDispatchCustomer] = useState('');
  const [dispatchBrand, setDispatchBrand] = useState('深信服');
  const [dispatchMode, setDispatchMode] = useState<'远程' | '上门' | '驻场'>('远程');
  const [dispatchDays, setDispatchDays] = useState(1.5);
  const [togglingFollow, setTogglingFollow] = useState(false);
  const [loadingTab, setLoadingTab] = useState(false);
  const [tabFailed, setTabFailed] = useState(false);
  const tabRail = useRef<HTMLDivElement>(null);
  const reqSeqRef = useRef(0);
  const tabReqSeqRef = useRef(0);

  const load360 = useCallback(async () => {
    if (!partnerId) return;
    const seq = ++reqSeqRef.current;
    setLoading360(true);
    try {
      const res = await assetChannelApi.getChannel360(partnerId, { periodType, year: new Date().getFullYear() });
      if (seq === reqSeqRef.current) setDetail(res);
    } catch {
      if (seq === reqSeqRef.current) setDetail(null);
    } finally {
      if (seq === reqSeqRef.current) setLoading360(false);
    }
  }, [partnerId, periodType, reloadKey]);

  const loadTabData = useCallback(async () => {
    if (!partnerId) return;
    const seq = ++tabReqSeqRef.current;
    setLoadingTab(true);
    setTabFailed(false);
    try {
      if (activeTab === 'main' || activeTab === 'briefings') {
        const b = await assetChannelApi.listChannelTabRecords(partnerId, 'briefings');
        if (seq === tabReqSeqRef.current && b.source === 'fallback') setTabFailed(true);
        if (seq === tabReqSeqRef.current) setBriefings(b.briefings || []);
      }
      if (activeTab === 'contracts') {
        const c = await assetChannelApi.listChannelTabRecords(partnerId, 'contracts');
        if (seq === tabReqSeqRef.current && c.source === 'fallback') setTabFailed(true);
        if (seq === tabReqSeqRef.current) setContracts(c.contracts || []);
      }
      if (
        activeTab === 'opportunities' ||
        activeTab === 'renewals' ||
        activeTab === 'loans' ||
        activeTab === 'deliveries' ||
        activeTab === 'supports'
      ) {
        setTabItems([]);
        const res = await assetChannelApi.listChannelTabRecords(partnerId, activeTab as ChannelTabKey);
        if (seq === tabReqSeqRef.current && res.source === 'fallback') setTabFailed(true);
        if (seq === tabReqSeqRef.current) setTabItems(res.items || []);
      }
    } catch {
      if (seq === tabReqSeqRef.current) setTabFailed(true);
    } finally {
      if (seq === tabReqSeqRef.current) setLoadingTab(false);
    }
  }, [partnerId, activeTab, reloadKey]);

  useEffect(() => {
    setDetail(null);
    setBriefings([]);
    setContracts([]);
    setTabItems([]);
    setRemarkInput('');
    setEditOpen(false);
    setDispatchOpen(false);
    setTabFailed(false);
    if (!partnerId) return;
    setActiveTab('main');
    setMainSubTab('profile');
  }, [partnerId]);

  useEffect(() => {
    void load360();
    return () => { reqSeqRef.current += 1; };
  }, [load360]);

  useEffect(() => {
    void loadTabData();
    return () => { tabReqSeqRef.current += 1; };
  }, [loadTabData]);

  useEffect(() => {
    const rail = tabRail.current;
    const tab = rail?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!tab || !rail || rail.scrollWidth <= rail.clientWidth) return;
    rail.scrollBy({
      left: tab.getBoundingClientRect().left - rail.getBoundingClientRect().left + (tab.offsetWidth - rail.clientWidth) / 2,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }, [activeTab, detail?.partner.id]);

  const handleSubmitRemark = async () => {
    if (!partnerId || !remarkInput.trim() || submittingRemark) return;
    setSubmittingRemark(true);
    try {
      await assetChannelApi.addChannelFollowUp(partnerId, {
        content: remarkInput.trim(),
        operator: operatorName,
      });
      setRemarkInput('');
      onToast('已记录渠道跟进动态', 'success');
      await load360();
      onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '提交跟进失败', 'error');
    } finally {
      setSubmittingRemark(false);
    }
  };

  const openEdit = () => {
    if (!detail) return;
    setEditStage(detail.partner.coopStage);
    setEditLevel(detail.partner.level || detail.partner.tier);
    setEditTierGroup(detail.partner.tierGroup);
    setEditScale(detail.partner.employeeScale);
    setEditUpstream(detail.partner.upstreamChannel || '');
    setEditMainBiz(detail.partner.mainBusiness || '');
    setEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!partnerId || savingEdit) return;
    setSavingEdit(true);
    try {
      await assetChannelApi.updateChannelPartner(partnerId, {
        coopStage: editStage,
        level: editLevel,
        tierGroup: editTierGroup,
        employeeScale: editScale,
        upstreamChannel: editUpstream.trim(),
        mainBusiness: editMainBiz.trim(),
      });
      setEditOpen(false);
      onToast('渠道信息已更新', 'success');
      await load360();
      onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '更新渠道信息失败', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const openDispatchModal = (presetBrand?: string) => {
    if (!detail) return;
    setDispatchBrand(presetBrand || detail.partner.brands[0] || '深信服');
    setDispatchTitle(`${presetBrand || detail.partner.brands[0] || '安全产品'} 技术支持协同工单`);
    setDispatchCustomer('重点终端客户');
    setDispatchMode('远程');
    setDispatchDays(1.5);
    setDispatchOpen(true);
  };

  const handleConfirmDispatch = async () => {
    if (!partnerId || !detail || dispatching || !dispatchTitle.trim()) return;
    setDispatching(true);
    try {
      await assetChannelApi.dispatchChannelSupportTicket(partnerId, {
        title: dispatchTitle.trim(),
        customerName: dispatchCustomer.trim() || '重点终端客户',
        brand: dispatchBrand,
        serviceMode: dispatchMode,
        plannedManDays: dispatchDays,
        ownerName: detail.partner.serviceSpecialistName || detail.partner.presalesOwnerName || '吴思琪',
        operatorName,
      });
      setDispatchOpen(false);
      onToast('已派发渠道技术支持工单', 'success');
      setActiveTab('supports');
      await Promise.all([load360(), loadTabData()]);
      onUpdated();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '派发工单失败', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const handleToggleFollow = async () => {
    if (!partnerId || togglingFollow) return;
    setTogglingFollow(true);
    try {
      const followed = await assetChannelApi.toggleChannelFollow(partnerId);
      onToast(followed ? '已关注该渠道' : '已取消关注', 'info');
      await load360();
    } catch (err) {
      onToast(err instanceof Error ? err.message : '更新关注状态失败', 'error');
    } finally {
      setTogglingFollow(false);
    }
  };

  const p = detail?.partner;
  const sb = detail?.salesBrief;
  const tc = detail?.tabCounts;

  const mainTabs: { key: MainTabId; label: string; count?: number }[] = [
    { key: 'main', label: '主信息' },
    { key: 'briefings', label: '项目汇报', count: tc?.briefings },
    { key: 'customers', label: '关联客户', count: tc?.customers },
    { key: 'opportunities', label: '关联商机', count: tc?.opportunities },
    { key: 'renewals', label: '营销商机', count: tc?.renewals },
    { key: 'loans', label: '借测明细', count: tc?.loans },
    { key: 'contracts', label: '销售合同', count: tc?.contracts },
    { key: 'deliveries', label: '项目实施', count: tc?.deliveries },
    { key: 'supports', label: '技术支持', count: tc?.supports },
  ];

  return (
    <>
      <Drawer
        open={Boolean(partnerId)}
        onClose={() => { if (!submittingRemark && !savingEdit && !dispatching) onClose(); }}
        title={p?.name || '渠道详情'}
        widthClass="max-w-[1180px]"
        bodyClassName="!px-3 sm:!px-5 [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]"
        badge={
          p ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <CodeChip value={p.code} />
              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#2356D8]">
                {p.coopStage}
              </span>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200/80">
                {p.level || p.tier}
              </span>
              <StatusBadge value={p.isPublicSea ? '待认领' : p.status === '合作中' ? '生效中' : p.status} />
            </div>
          ) : undefined
        }
        subtitle={
          p
            ? `${p.region} · 规模 ${p.employeeScale} · 接口人 ${p.owner} · 未跟进 ${p.overdueFollowDays} 天`
            : undefined
        }
        headerExtra={
          p ? (
            <div className="hidden items-center gap-1.5 lg:flex">
              <button
                type="button"
                disabled={togglingFollow}
                aria-pressed={Boolean(detail?.isFollowed)}
                onClick={() => void handleToggleFollow()}
                className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[9px] border px-2.5 text-xs font-medium transition disabled:opacity-50 ${
                  detail?.isFollowed
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-[#DCE3EE] bg-white text-slate-600 hover:border-amber-300 hover:text-amber-700'
                }`}
              >
                <Star className={`h-3.5 w-3.5 ${detail?.isFollowed ? 'fill-amber-500 text-amber-500' : ''}`} />
                <span>{detail?.isFollowed ? '已关注' : '关注'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivityOpen(true);
                  setTimeout(() => remarkInputRef.current?.focus(), 60);
                }}
                className="oa-btn-ghost h-7 whitespace-nowrap px-2.5 text-xs"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-[#2356D8]" />
                备注
              </button>
              {canManage && (
                <button type="button" onClick={openEdit} className="oa-btn-ghost h-7 whitespace-nowrap px-2.5 text-xs">
                  <Edit3 className="h-3.5 w-3.5" />
                  编辑
                </button>
              )}
              {canManage && (
                <button
                  type="button"
                  onClick={() => openDispatchModal()}
                  className="oa-btn-ghost h-7 whitespace-nowrap px-2.5 text-xs"
                >
                  <Wrench className="h-3.5 w-3.5 text-[#0E7490]" />
                  派发工单
                </button>
              )}
              {canManage && (
                <button
                  type="button"
                  onClick={() => onMoveToSea(p.id, Boolean(p.isPublicSea))}
                  className="oa-btn-ghost h-7 whitespace-nowrap px-2.5 text-xs"
                >
                  <Waves className="h-3.5 w-3.5 text-[#D97706]" />
                  {p.isPublicSea ? '公海认领' : '转入公海'}
                </button>
              )}
            </div>
          ) : undefined
        }
      >
        {loading360 && !detail ? (
          <div role="status" aria-busy="true" aria-label="加载渠道档案" className="space-y-3 py-4">
            <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-64 animate-pulse rounded-xl bg-slate-100" />
          </div>
        ) : !detail || !p || !sb ? (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-xs text-slate-500">
            <span>暂未获取到该渠道的全景档案</span>
            <button type="button" onClick={() => void load360()} className="oa-btn-ghost h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" />
              重新加载
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {detail.source === 'fallback' && (
              <div role="alert" className="flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                渠道档案未能更新
                <button type="button" className="oa-btn-ghost h-8 text-xs" disabled={loading360} onClick={() => void load360()}>重新加载</button>
              </div>
            )}
            {/* 手机端快捷操作条 (<640px) */}
            <div className="flex flex-wrap items-center gap-1.5 lg:hidden [&>button]:!h-9">
              <button
                type="button"
                disabled={togglingFollow}
                aria-pressed={Boolean(detail.isFollowed)}
                onClick={() => void handleToggleFollow()}
                className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-xs font-medium transition disabled:opacity-50 ${
                  detail.isFollowed
                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                    : 'border-[#DCE3EE] bg-white text-slate-600'
                }`}
              >
                <Star className={`h-3 w-3 ${detail.isFollowed ? 'fill-amber-500 text-amber-500' : ''}`} />
                {detail.isFollowed ? '已关注' : '关注'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivityOpen(true);
                  setTimeout(() => remarkInputRef.current?.focus(), 60);
                }}
                className="oa-btn-ghost h-7 px-2 text-xs"
              >
                <MessageSquarePlus className="h-3 w-3 text-[#2356D8]" />
                备注
              </button>
              {canManage && (
                <button type="button" onClick={openEdit} className="oa-btn-ghost h-7 px-2 text-xs">
                  <Edit3 className="h-3 w-3" />
                  编辑
                </button>
              )}
              {canManage && (
                <button type="button" onClick={() => openDispatchModal()} className="oa-btn-ghost h-7 px-2 text-xs">
                  <Wrench className="h-3 w-3 text-[#0E7490]" />
                  派发工单
                </button>
              )}
              {canManage && (
                <button type="button" onClick={() => onMoveToSea(p.id, Boolean(p.isPublicSea))} className="oa-btn-ghost h-7 px-2 text-xs">
                  <Waves className="h-3 w-3 text-[#D97706]" />
                  {p.isPublicSea ? '认领' : '转公海'}
                </button>
              )}
            </div>
            {/* 可折叠顶部销售简报（双行紧凑 12 项核心指标） */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-3.5 py-2">
                <button
                  type="button"
                  aria-expanded={briefOpen}
                  onClick={() => setBriefOpen((v) => !v)}
                  className="flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-900"
                >
                  <span>销售简报</span>
                  {briefOpen ? <ChevronUp className="h-3.5 w-3.5 text-slate-400" /> : <ChevronDown className="h-3.5 w-3.5 text-slate-400" />}
                </button>
                <div className="flex items-center gap-2">
                  <SegmentedTabs
                    layoutId="channel-360-brief-period"
                    value={periodType}
                    onChange={(v) => setPeriodType(v as 'YEAR' | 'QUARTER' | 'MONTH')}
                    options={[
                      { value: 'YEAR', label: '年' },
                      { value: 'QUARTER', label: '季' },
                      { value: 'MONTH', label: '月' },
                    ]}
                  />
                  <button
                    type="button"
                    aria-expanded={activityOpen}
                    onClick={() => setActivityOpen((v) => !v)}
                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] px-2 text-[11px] font-medium text-slate-600 hover:text-[#2356D8]"
                  >
                    {activityOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
                    <span>数据动态</span>
                  </button>
                </div>
              </div>

              <AnimatePresence initial={false}>
                {briefOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="overflow-hidden"
                  >
                    <div className="grid grid-cols-2 divide-y divide-[#EDF2F7] text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6 sm:divide-x sm:divide-y-0">
                      {[
                        ['目标业绩', `¥${sb.completedAmount}/${sb.targetAmount}万`, 'text-slate-900'],
                        ['业绩完成率', `${sb.completionRate}%`, 'text-[#2356D8]'],
                        ['业绩同比', `${sb.yoyPct >= 0 ? '+' : ''}${sb.yoyPct}%`, sb.yoyPct >= 0 ? 'text-[#0F8A5F]' : 'text-[#DC2626]'],
                        ['营销续费业绩', `¥${sb.renewalActual}/${sb.renewalTarget}万`, 'text-slate-900'],
                        ['营销完成率', `${sb.renewalRate}%`, 'text-[#0F8A5F]'],
                        ['绩差流失', `¥${sb.gapLossAmount}万`, sb.gapLossAmount > 0 ? 'text-[#D97706]' : 'text-slate-500'],
                      ].map(([label, val, cls]) => (
                        <div key={label} className="px-3.5 py-2.5">
                          <div className="text-[11px] text-slate-500">{label}</div>
                          <div className={`mt-0.5 break-all text-[13px] font-bold ${cls}`}>{val}</div>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 divide-y divide-[#EDF2F7] border-t border-[#EDF2F7] bg-[#FAFBFD] text-xs tabular-nums sm:grid-cols-3 lg:grid-cols-6 sm:divide-x sm:divide-y-0">
                      {[
                        ['客户运营数', `${sb.customerOpsCount} 家`],
                        ['客户运营商机', `¥${sb.customerOpsOppAmount}万`],
                        ['商机成功率', `${sb.oppWinRate}%`],
                        ['客户巡检数', `${sb.customerInspectCount} 次`],
                        ['巡检转化商机', `¥${sb.inspectOppAmount}万`],
                        ['客户流失率', `${sb.customerChurnRate}%`],
                      ].map(([label, val]) => (
                        <div key={label} className="px-3.5 py-2">
                          <div className="text-[11px] text-slate-500">{label}</div>
                          <div className="mt-0.5 break-all text-[12.5px] font-semibold text-slate-800">{val}</div>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* 9 大主标签页导航 */}
            <div role="group" ref={tabRail} aria-label="渠道详情栏目" onKeyDown={moveTabFocus} className="flex items-center gap-1 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1.5">
              {mainTabs.map((t) => {
                const active = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setActiveTab(t.key)}
                    className={`relative isolate inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors sm:min-h-8 ${
                      active
                        ? 'font-semibold text-white'
                        : 'text-slate-600 hover:bg-[#F3F6FA] hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="channel-detail-active-tab"
                        className="absolute inset-0 -z-10 rounded-lg bg-[#2356D8]"
                        transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                      />
                    )}
                    <span>{t.label}</span>
                    {t.count !== undefined && (
                      <span
                        className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                          active ? 'bg-white/20 text-white' : 'bg-[#F3F6FA] text-slate-500'
                        }`}
                      >
                        {t.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* 主内容区 + 右侧可折叠数据动态栏 */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                {tabFailed && (
                  <div role="alert" className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    {activeTab === 'main' ? '汇报记录未能更新' : '当前栏目未能更新'}
                    <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => void loadTabData()}>重新加载</button>
                  </div>
                )}
                {activeTab === 'main' && (
                  <ChannelMainInfoPanel
                    detail={detail}
                    briefings={briefings}
                    subTab={mainSubTab}
                    onSubTabChange={setMainSubTab}
                    canUnmaskPhone={canUnmaskPhone}
                    canManage={canManage}
                    operatorName={operatorName}
                    onDispatchSupport={openDispatchModal}
                    onReload={() => {
                      void load360();
                      void loadTabData();
                    }}
                    onToast={onToast}
                  />
                )}
                {loadingTab && (activeTab === 'briefings' || activeTab === 'contracts') && (
                  <div className="oa-skeleton h-36 rounded-xl" role="status"><span className="sr-only">加载渠道记录</span></div>
                )}
                {activeTab === 'briefings' && !loadingTab && (
                  <ChannelBriefingsTab
                    partnerId={p.id}
                    partnerName={p.name}
                    defaultTarget={p.annualTarget}
                    defaultCompleted={p.actualAmount}
                    reporterName={operatorName}
                    briefings={briefings}
                    canManage={canManage}
                    onCreated={() => {
                      void loadTabData();
                      void load360();
                    }}
                    onToast={onToast}
                  />
                )}
                {activeTab === 'customers' && (
                  <ChannelRelatedCustomersTab
                    partnerId={p.id}
                    canManage={canManage}
                    onToast={onToast}
                    onChanged={() => void load360()}
                  />
                )}
                {activeTab === 'contracts' && !loadingTab && (
                  <ChannelSalesContractsTab
                    partnerId={p.id}
                    contracts={contracts}
                    operatorName={operatorName}
                    canManage={canManage}
                    onConverted={() => {
                      void loadTabData();
                      void load360();
                    }}
                    onToast={onToast}
                  />
                )}
                {(activeTab === 'opportunities' ||
                  activeTab === 'renewals' ||
                  activeTab === 'loans' ||
                  activeTab === 'deliveries' ||
                  activeTab === 'supports') && (
                  <ChannelDomainTabView
                    partnerId={p.id}
                    tab={activeTab}
                    items={tabItems}
                    loading={loadingTab}
                    canManage={canManage}
                    operatorName={operatorName}
                    onDispatchSupport={() => openDispatchModal()}
                    onReload={() => {
                      void loadTabData();
                      void load360();
                    }}
                    onToast={onToast}
                  />
                )}
              </div>

              <AnimatePresence initial={false}>
                {activityOpen && (
                  <motion.aside
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 16 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="w-full min-w-0 shrink-0 space-y-3 rounded-xl border border-[#E2E8F0] bg-white p-3.5 text-xs lg:w-[276px]"
                  >
                    <div className="flex items-center justify-between border-b border-[#EDF2F7] pb-2">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <Activity className="h-3.5 w-3.5 text-[#2356D8]" />
                        数据动态
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          navigate(`/application/sales/projectManage?channel=${encodeURIComponent(p.name)}`);
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#2356D8] transition hover:bg-[#DCE7FE]"
                      >
                        <ArrowUpRight className="h-3 w-3" />
                        查看商机
                      </button>
                    </div>

                    {/* 协同团队成员 */}
                    <div className="border-b border-[#EDF2F7] pb-2.5">
                      <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                        <Users className="h-3 w-3 text-[#2356D8]" />
                        <span>服务团队</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <div className="rounded-md bg-[#F7F9FC] px-2 py-1">
                          <span className="text-slate-400">接口人：</span>
                          <span className="font-medium text-slate-800">{p.owner}</span>
                        </div>
                        <div className="rounded-md bg-[#F7F9FC] px-2 py-1">
                          <span className="text-slate-400">专员：</span>
                          <span className="font-medium text-slate-800">{p.serviceSpecialistName || '-'}</span>
                        </div>
                        <div className="rounded-md bg-[#F7F9FC] px-2 py-1">
                          <span className="text-slate-400">售前：</span>
                          <span className="font-medium text-slate-800">{p.presalesOwnerName || '-'}</span>
                        </div>
                        <div className="flex items-center gap-0.5 rounded-md bg-[#F7F9FC] px-2 py-1">
                          <span className="shrink-0 text-slate-400">原厂：</span>
                          <span className="truncate font-medium text-slate-800" title={p.vendorLiaison || '-'}>{p.vendorLiaison || '-'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <textarea
                        aria-label="渠道跟进备注" disabled={submittingRemark}
                        ref={remarkInputRef}
                        rows={2}
                        value={remarkInput}
                        onChange={(e) => setRemarkInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (!e.nativeEvent.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter' && remarkInput.trim()) {
                            e.preventDefault();
                            void handleSubmitRemark();
                          }
                        }}
                        placeholder="填写跟进备注，Ctrl + Enter 提交"
                        className="oa-input min-h-[58px] resize-none py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={!remarkInput.trim() || submittingRemark}
                        onClick={() => void handleSubmitRemark()}
                        className="oa-btn-brand h-7 w-full justify-center text-xs disabled:opacity-45"
                      >
                        <Send className="h-3 w-3" />
                        {submittingRemark ? '提交中...' : '记录跟进'}
                      </button>
                    </div>
                    <div className="max-h-[340px] space-y-2.5 overflow-y-auto border-t border-[#EDF2F7] pt-3">
                      {p.followLogs.length === 0 ? (
                        <div className="py-4 text-center text-[11px] text-slate-400">暂无跟进动态记录</div>
                      ) : (
                        p.followLogs.map((log, i) => (
                          <div key={log.id} className="relative border-l-2 border-[#DCE3EE] pl-2.5">
                            <span
                              className={`absolute -left-[5px] top-1 h-2 w-2 rounded-full ${
                                i === 0 ? 'bg-[#2356D8]' : 'bg-slate-300'
                              }`}
                            />
                            <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                              <span className="font-semibold text-slate-800">{log.operator}</span>
                              <span className="tabular-nums">{log.date}</span>
                            </div>
                            <p className="mt-0.5 whitespace-pre-wrap break-words leading-relaxed text-slate-600">{log.content}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.aside>
                )}
              </AnimatePresence>
            </div>
          </div>
        )}
      </Drawer>

      {/* 快捷编辑渠道属性弹窗 */}
      <Modal
        open={editOpen}
        onClose={() => !savingEdit && setEditOpen(false)}
        title="编辑渠道档案属性"
        icon={<Edit3 className="h-4 w-4" />}
        footer={
          <>
            <button type="button" disabled={savingEdit} onClick={() => setEditOpen(false)} className="oa-btn-ghost text-xs">取消</button>
            <button type="button" disabled={savingEdit} onClick={() => void handleSaveEdit()} className="oa-btn-primary text-xs">
              {savingEdit ? '保存中...' : '保存修改'}
            </button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-medium text-slate-600">合作阶段</label>
            <Select aria-label="合作阶段" value={editStage} onChange={setEditStage} className="w-full" options={dicts.coopStages.map((d) => ({ value: d.name, label: d.name }))} />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">合作等级</label>
            <Select aria-label="合作等级" value={editLevel} onChange={setEditLevel} className="w-full" options={dicts.coopLevels.map((d) => ({ value: d.name, label: d.name }))} />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">运营分层</label>
            <Select aria-label="运营分层" value={editTierGroup} onChange={setEditTierGroup} className="w-full" options={dicts.opsTiers.map((d) => ({ value: d.name, label: d.name }))} />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">企业规模</label>
            <Select aria-label="企业规模" value={editScale} onChange={setEditScale} className="w-full" options={['50人以下', '50-99人', '100-299人', '300-499人', '500人以上'].map((v) => ({ value: v, label: v }))} />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">上游渠道</label>
            <input aria-label="上游渠道" value={editUpstream} onChange={(e) => setEditUpstream(e.target.value)} placeholder="如：华南总代渠道线" className="oa-input" />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">主营业务</label>
            <input aria-label="主营业务" value={editMainBiz} onChange={(e) => setEditMainBiz(e.target.value)} placeholder="政企网络安全集成" className="oa-input" />
          </div>
        </div>
      </Modal>

      {/* 派发渠道技术支持工单弹窗 */}
      <Modal
        open={dispatchOpen}
        onClose={() => !dispatching && setDispatchOpen(false)}
        title="派发渠道技术支持工单"
        icon={<Wrench className="h-4 w-4" />}
        footer={
          <>
            <button type="button" disabled={dispatching} onClick={() => setDispatchOpen(false)} className="oa-btn-ghost text-xs">取消</button>
            <button type="button" disabled={dispatching || !dispatchTitle.trim()} onClick={() => void handleConfirmDispatch()} className="oa-btn-brand text-xs">
              {dispatching ? '派发中...' : '确认派发'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">支持主题 *</label>
            <input aria-label="工单标题" value={dispatchTitle} onChange={(e) => setDispatchTitle(e.target.value)} className="oa-input" placeholder="如：深信服零信任 POC 联调支持" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">关联终端客户</label>
              <input aria-label="终端客户" value={dispatchCustomer} onChange={(e) => setDispatchCustomer(e.target.value)} className="oa-input" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">原厂产品线</label>
              <Select
                aria-label="原厂产品线"
                value={dispatchBrand}
                onChange={setDispatchBrand}
                className="w-full"
                options={(p?.brands.length ? p.brands : ['深信服', '华为', 'IP-guard']).map((b) => ({
                  value: b,
                  label: <VendorLogo brand={b} size="xs" showName />,
                }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">服务方式</label>
              <Select
                aria-label="服务方式"
                value={dispatchMode}
                onChange={setDispatchMode}
                className="w-full"
                options={['远程', '上门', '驻场'].map((v) => ({ value: v, label: v }))}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">计划投入人天</label>
              <InputNumber aria-label="计划投入人天" min={0.5} max={30} step={0.5} value={dispatchDays} onChange={(v) => setDispatchDays(Number(v) || 1)} className="w-full" />
            </div>
          </div>
        </div>
      </Modal>
    </>
  );
};
