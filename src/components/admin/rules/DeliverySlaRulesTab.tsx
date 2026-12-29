import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  ClipboardCheck,
  Clock,
  Headphones,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { IS_DMP } from '@/config/productLine';
import { SpringSwitch } from '@/components/admin/AdminCraftKit';
import { DeliveryStageTemplateModal } from '@/components/consign/DeliveryStageTemplateModal';
import {
  MetricBand,
  MetricTile,
  SegmentedTabs,
  SurfaceCard,
} from '@/components/ui/StripeKit';
import {
  DEFAULT_DELIVERY_RULE_SET,
  DELIVERY_RULE_STORAGE_KEY,
  normalizeDeliveryRuleSet,
  type DeliveryChecklistRuleItem,
  type DeliveryRuleSet,
} from '@/services/api/delivery.api';
import {
  DEFAULT_SERVICE_TICKET_RULE_SET,
  SERVICE_TICKET_RULE_STORAGE_KEY,
  normalizeServiceTicketRuleSet,
  type ServiceTicketRuleSet,
} from '@/services/api/serviceTicket.api';
import { useStaffDirectory } from '@/services/api/staffDirectory.api';
import { API_MODE, request } from '@/services/http';
import { useOAStore } from '@/store/OAStoreContext';

export interface CrmChannelRebateTier {
  level: string;
  rebatePct: number;
  defaultTargetWan: number;
  creditDays: number;
}

export interface CrmChannelRuleSet {
  customerSilenceDays: number;
  leadRecycleDays: number;
  channelInactiveWarnDays: number;
  channelRebateRates: CrmChannelRebateTier[];
}

export const CRM_RULE_STORAGE_KEY = 'zhonganoa_rule_set_crm_v1';

export const DEFAULT_CRM_CHANNEL_RULE_SET: CrmChannelRuleSet = {
  customerSilenceDays: 30,
  leadRecycleDays: 30,
  channelInactiveWarnDays: 14,
  channelRebateRates: [
    { level: '金牌总代', rebatePct: 6, defaultTargetWan: 1200, creditDays: 90 },
    { level: '核心银牌', rebatePct: 5, defaultTargetWan: 600, creditDays: 60 },
    { level: '认证伙伴', rebatePct: 4, defaultTargetWan: 100, creditDays: 30 },
  ],
};

function normalizeCrmChannelRuleSet(raw: unknown): CrmChannelRuleSet {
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

  const silence = Number(source.customerSilenceDays);
  const recycle = Number(source.leadRecycleDays);
  const inactive = Number(source.channelInactiveWarnDays);
  const rawRates = Array.isArray(source.channelRebateRates) ? source.channelRebateRates : [];

  const channelRebateRates: CrmChannelRebateTier[] =
    DEFAULT_CRM_CHANNEL_RULE_SET.channelRebateRates.map((fb) => {
      const matched = rawRates.find(
        (item): item is Record<string, unknown> =>
          Boolean(
            item &&
              typeof item === 'object' &&
              String((item as Record<string, unknown>).level || '').trim() === fb.level
          )
      );
      const pct = Number(matched?.rebatePct);
      const target = Number(matched?.defaultTargetWan);
      const days = Number(matched?.creditDays);
      return {
        level: fb.level,
        rebatePct: Number.isFinite(pct) && pct >= 0 && pct <= 100 ? Number(pct) : fb.rebatePct,
        defaultTargetWan:
          Number.isFinite(target) && target > 0 ? Math.round(target) : fb.defaultTargetWan,
        creditDays: Number.isFinite(days) && days >= 0 ? Math.round(days) : fb.creditDays,
      };
    });

  return {
    customerSilenceDays:
      Number.isFinite(silence) && silence > 0
        ? Math.round(silence)
        : DEFAULT_CRM_CHANNEL_RULE_SET.customerSilenceDays,
    leadRecycleDays:
      Number.isFinite(recycle) && recycle > 0
        ? Math.round(recycle)
        : DEFAULT_CRM_CHANNEL_RULE_SET.leadRecycleDays,
    channelInactiveWarnDays:
      Number.isFinite(inactive) && inactive > 0
        ? Math.round(inactive)
        : DEFAULT_CRM_CHANNEL_RULE_SET.channelInactiveWarnDays,
    channelRebateRates,
  };
}

async function fetchAdminRuleSet<T>(
  key: 'delivery' | 'serviceticket' | 'crm',
  storageKey: string,
  normalizer: (raw: unknown) => T,
  fallback: T,
  signal?: AbortSignal
): Promise<T> {
  if (API_MODE !== 'remote') {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return normalizer(JSON.parse(saved));
    } catch {
      // ignore storage read error
    }
    return fallback;
  }
  const res = await request<unknown>(`/admin/rules/sets/${key}`, {
    method: 'GET',
    signal,
  });
  return normalizer(res.data);
}

async function saveAdminRuleSet<T>(
  key: 'delivery' | 'serviceticket' | 'crm',
  storageKey: string,
  payload: T
): Promise<void> {
  if (API_MODE !== 'remote') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // ignore storage quota error
    }
    return;
  }
  await request<unknown>(`/admin/rules/sets/${key}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

type SectionScope = 'all' | 'delivery' | 'serviceticket' | 'crm';

const GRADE_OPTIONS = ['SS', 'S', 'A', '标准'] as const;
const STAGE_BADGE_CLASS: Record<DeliveryChecklistRuleItem['stage'], string> = {
  启动: 'bg-[#EEF3FF] text-[#1D46B8]',
  执行: 'bg-cyan-50 text-[#0E7490]',
  收尾: 'bg-emerald-50 text-[#0F8A5F]',
};
const PRIORITY_TONE_CLASS: Record<'紧急' | '高优' | '常规', string> = {
  紧急: 'bg-rose-50 text-[#DC2626] ring-rose-200',
  高优: 'bg-amber-50 text-[#B45309] ring-amber-200',
  常规: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
};

export const DeliverySlaRulesTab: React.FC<{
  onDraftState?: (dirty: boolean, saving: boolean) => void;
}> = ({ onDraftState }) => {
  const { user, pushToast, isFeatureEnabled } = useOAStore();
  const stageTemplateProps = {
    operatorName: user?.name || '管理员',
    channelEnabled: IS_DMP && isFeatureEnabled('basics.channel'),
  };
  const { staff, loading: staffLoading } = useStaffDirectory(true);
  const [stageModalOpen, setStageModalOpen] = useState(false);

  const [section, setSection] = useState<SectionScope>('all');
  const [checklistTab, setChecklistTab] = useState<'delivery' | 'test'>('delivery');
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<'all' | 'delivery' | 'serviceticket' | 'crm' | null>(null);

  const [deliveryRules, setDeliveryRules] = useState<DeliveryRuleSet>(DEFAULT_DELIVERY_RULE_SET);
  const [ticketRules, setTicketRules] = useState<ServiceTicketRuleSet>(DEFAULT_SERVICE_TICKET_RULE_SET);
  const [crmRules, setCrmRules] = useState<CrmChannelRuleSet>(DEFAULT_CRM_CHANNEL_RULE_SET);
  const [savedSnapshots, setSavedSnapshots] = useState({
    delivery: DEFAULT_DELIVERY_RULE_SET,
    serviceticket: DEFAULT_SERVICE_TICKET_RULE_SET,
    crm: DEFAULT_CRM_CHANNEL_RULE_SET,
  });
  const [savedFlashKey, setSavedFlashKey] = useState<'all' | 'delivery' | 'serviceticket' | 'crm' | null>(null);

  const [dirtyMap, setDirtyMap] = useState({
    delivery: false,
    serviceticket: false,
    crm: false,
  });

  const triggerSavedFlash = (key: 'all' | 'delivery' | 'serviceticket' | 'crm') => {
    setSavedFlashKey(key);
    window.setTimeout(() => {
      setSavedFlashKey((cur) => (cur === key ? null : cur));
    }, 1800);
  };

  // 标签与快捷回复草稿输入
  const [newRiskTitle, setNewRiskTitle] = useState('');
  const [newFaultCategory, setNewFaultCategory] = useState('');
  const [newMspCategory, setNewMspCategory] = useState('');
  const [newQuickReply, setNewQuickReply] = useState('');

  const loadAllRules = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const [del, srv, crm] = await Promise.all([
          fetchAdminRuleSet(
            'delivery',
            DELIVERY_RULE_STORAGE_KEY,
            normalizeDeliveryRuleSet,
            DEFAULT_DELIVERY_RULE_SET,
            signal
          ),
          fetchAdminRuleSet(
            'serviceticket',
            SERVICE_TICKET_RULE_STORAGE_KEY,
            normalizeServiceTicketRuleSet,
            DEFAULT_SERVICE_TICKET_RULE_SET,
            signal
          ),
          fetchAdminRuleSet(
            'crm',
            CRM_RULE_STORAGE_KEY,
            normalizeCrmChannelRuleSet,
            DEFAULT_CRM_CHANNEL_RULE_SET,
            signal
          ),
        ]);
        if (signal?.aborted) return;
        setDeliveryRules(del);
        setTicketRules(srv);
        setCrmRules(crm);
        setSavedSnapshots({ delivery: del, serviceticket: srv, crm });
        setDirtyMap({ delivery: false, serviceticket: false, crm: false });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        pushToast(err instanceof Error ? err.message : '加载规则失败，已展示默认配置', 'warning');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [pushToast]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAllRules(controller.signal);
    return () => controller.abort();
  }, [loadAllRules]);

  const hasAnyDirty = dirtyMap.delivery || dirtyMap.serviceticket || dirtyMap.crm;

  React.useEffect(() => {
    onDraftState?.(hasAnyDirty, Boolean(savingKey));
  }, [onDraftState, hasAnyDirty, savingKey]);

  const updateDelivery = (updater: (prev: DeliveryRuleSet) => DeliveryRuleSet) => {
    setDeliveryRules(updater);
    setDirtyMap((prev) => ({ ...prev, delivery: true }));
  };

  const updateTicket = (updater: (prev: ServiceTicketRuleSet) => ServiceTicketRuleSet) => {
    setTicketRules(updater);
    setDirtyMap((prev) => ({ ...prev, serviceticket: true }));
  };

  const updateCrm = (updater: (prev: CrmChannelRuleSet) => CrmChannelRuleSet) => {
    setCrmRules(updater);
    setDirtyMap((prev) => ({ ...prev, crm: true }));
  };

  const handleSaveOne = async (key: 'delivery' | 'serviceticket' | 'crm') => {
    if (savingKey) return;
    setSavingKey(key);
    try {
      if (key === 'delivery') {
        await saveAdminRuleSet('delivery', DELIVERY_RULE_STORAGE_KEY, deliveryRules);
        setSavedSnapshots((prev) => ({ ...prev, delivery: deliveryRules }));
        setDirtyMap((prev) => ({ ...prev, delivery: false }));
        triggerSavedFlash('delivery');
        pushToast('交付与测试规则已保存', 'success');
      } else if (key === 'serviceticket') {
        await saveAdminRuleSet('serviceticket', SERVICE_TICKET_RULE_STORAGE_KEY, ticketRules);
        setSavedSnapshots((prev) => ({ ...prev, serviceticket: ticketRules }));
        setDirtyMap((prev) => ({ ...prev, serviceticket: false }));
        triggerSavedFlash('serviceticket');
        pushToast('工单 SLA 规则已保存', 'success');
      } else {
        await saveAdminRuleSet('crm', CRM_RULE_STORAGE_KEY, crmRules);
        setSavedSnapshots((prev) => ({ ...prev, crm: crmRules }));
        setDirtyMap((prev) => ({ ...prev, crm: false }));
        triggerSavedFlash('crm');
        pushToast(IS_DMP ? '客户与渠道规则已保存' : '客户规则已保存', 'success');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '规则保存失败', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleSaveAll = async () => {
    if (savingKey) return;
    setSavingKey('all');
    try {
      await Promise.all([
        saveAdminRuleSet('delivery', DELIVERY_RULE_STORAGE_KEY, deliveryRules),
        saveAdminRuleSet('serviceticket', SERVICE_TICKET_RULE_STORAGE_KEY, ticketRules),
        saveAdminRuleSet('crm', CRM_RULE_STORAGE_KEY, crmRules),
      ]);
      setSavedSnapshots({ delivery: deliveryRules, serviceticket: ticketRules, crm: crmRules });
      setDirtyMap({ delivery: false, serviceticket: false, crm: false });
      triggerSavedFlash('all');
      pushToast('全部规则已保存', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '保存失败，请稍后重试', 'error');
    } finally {
      setSavingKey(null);
    }
  };

  const handleRevertChanges = () => {
    setDeliveryRules(savedSnapshots.delivery);
    setTicketRules(savedSnapshots.serviceticket);
    setCrmRules(savedSnapshots.crm);
    setDirtyMap({ delivery: false, serviceticket: false, crm: false });
    pushToast('已还原未保存的修改', 'info');
  };

  const handleResetDefaults = () => {
    setDeliveryRules(DEFAULT_DELIVERY_RULE_SET);
    setTicketRules(DEFAULT_SERVICE_TICKET_RULE_SET);
    setCrmRules(DEFAULT_CRM_CHANNEL_RULE_SET);
    setDirtyMap({ delivery: true, serviceticket: true, crm: true });
    pushToast('已重置为推荐默认值，点击保存后生效', 'info');
  };

  const urgentSla = useMemo(
    () => ticketRules.slaByPriority.find((s) => s.priority === '紧急') || ticketRules.slaByPriority[0],
    [ticketRules.slaByPriority]
  );

  const deliveryRequiredCount = useMemo(
    () => deliveryRules.deliveryChecklist.filter((i) => i.required).length,
    [deliveryRules.deliveryChecklist]
  );

  const testRequiredCount = useMemo(
    () => deliveryRules.testChecklist.filter((i) => i.required).length,
    [deliveryRules.testChecklist]
  );

  const activeChecklist =
    checklistTab === 'delivery' ? deliveryRules.deliveryChecklist : deliveryRules.testChecklist;

  const toggleKcpGrade = (grade: string) => {
    updateDelivery((prev) => {
      const exists = prev.kcpRequiredGrades.includes(grade);
      const next = exists
        ? prev.kcpRequiredGrades.filter((g) => g !== grade)
        : [...prev.kcpRequiredGrades, grade];
      return { ...prev, kcpRequiredGrades: next };
    });
  };

  const addRiskTitle = () => {
    const val = newRiskTitle.trim();
    if (!val) return;
    if (deliveryRules.riskNoticeTitles.includes(val)) {
      setNewRiskTitle('');
      return;
    }
    updateDelivery((prev) => ({
      ...prev,
      riskNoticeTitles: [...prev.riskNoticeTitles, val],
    }));
    setNewRiskTitle('');
  };

  const addTagItem = (field: 'categories' | 'mspCategories', raw: string, reset: () => void) => {
    const val = raw.trim();
    if (!val) return;
    if (ticketRules[field].includes(val)) {
      reset();
      return;
    }
    updateTicket((prev) => ({
      ...prev,
      [field]: [...prev[field], val],
    }));
    reset();
  };

  const addQuickReply = () => {
    const val = newQuickReply.trim();
    if (!val) return;
    updateTicket((prev) => ({
      ...prev,
      quickReplies: [...prev.quickReplies, val],
    }));
    setNewQuickReply('');
  };

  const showDelivery = section === 'all' || section === 'delivery';
  const showTicket = section === 'all' || section === 'serviceticket';
  const showCrm = section === 'all' || section === 'crm';

  return (
    <div className="pb-8">
      <MetricBand cols={4}>
        <MetricTile
          label="KCP 必审级别"
          value={deliveryRules.kcpRequiredGrades.length ? deliveryRules.kcpRequiredGrades.join(' / ') : '未启用'}
          subLabel={`复核审批：${deliveryRules.requireReviewApprovalBeforePush ? '强制开启' : '可选'}`}
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          tone="brand"
          active={section === 'delivery'}
          onClick={() => setSection((cur) => (cur === 'delivery' ? 'all' : 'delivery'))}
        />
        <MetricTile
          label="紧急工单 SLA"
          value={`${urgentSla?.responseMinutes ?? 15} 分钟`}
          subLabel={`解决时限 ${urgentSla?.resolveHours ?? 4} 小时`}
          icon={<Clock className="h-3.5 w-3.5" />}
          tone="rose"
          active={section === 'serviceticket'}
          onClick={() => setSection((cur) => (cur === 'serviceticket' ? 'all' : 'serviceticket'))}
        />
        <MetricTile
          label="维保临期提醒"
          value={ticketRules.warrantyNoticeDays}
          unit="天"
          subLabel={`默认：${ticketRules.defaultAssigneeName || '未指定'}`}
          icon={<Headphones className="h-3.5 w-3.5" />}
          tone="teal"
          active={section === 'serviceticket'}
          onClick={() => setSection((cur) => (cur === 'serviceticket' ? 'all' : 'serviceticket'))}
        />
        <MetricTile
          label="线索回收周期"
          value={crmRules.leadRecycleDays}
          unit="天"
          subLabel={IS_DMP ? `沉默 ${crmRules.customerSilenceDays}天 · 渠道 ${crmRules.channelInactiveWarnDays}天` : `沉默客户预警 ${crmRules.customerSilenceDays}天`}
          icon={<Users className="h-3.5 w-3.5" />}
          tone="emerald"
          active={section === 'crm'}
          onClick={() => setSection((cur) => (cur === 'crm' ? 'all' : 'crm'))}
        />
      </MetricBand>

      <div className="space-y-4 px-3 sm:px-4 lg:px-6">
        {/* 内嵌式轻量分组切换与操作栏（避免双层顶栏） */}
        <div className="flex flex-col gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <SegmentedTabs
              layoutId="delivery-sla-rule-section"
              value={section}
              onChange={(v) => setSection(v as SectionScope)}
              options={[
                { value: 'all', label: '全部规则' },
                { value: 'delivery', label: '交付与测试', count: deliveryRequiredCount + testRequiredCount },
                { value: 'serviceticket', label: '工单 SLA', count: ticketRules.slaByPriority.length },
                { value: 'crm', label: IS_DMP ? '客户与渠道' : '客户与线索', count: IS_DMP ? crmRules.channelRebateRates.length : undefined },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
            {hasAnyDirty && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200">
                有未保存修改
              </span>
            )}
            {hasAnyDirty && (
              <button
                type="button"
                disabled={loading || Boolean(savingKey)}
                onClick={handleRevertChanges}
                className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>还原</span>
              </button>
            )}
            <button
              type="button"
              disabled={loading || Boolean(savingKey)}
              onClick={() => {
                    if (hasAnyDirty) {
                      pushToast('请先保存或还原规则', 'warning');
                      return;
                    }
                    void loadAllRules();
                  }}
              className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>刷新</span>
            </button>
            <button
              type="button"
              disabled={loading || Boolean(savingKey)}
              onClick={handleResetDefaults}
              className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-50"
            >
              <span>默认预设</span>
            </button>
            <button
              type="button"
              disabled={loading || Boolean(savingKey)}
              onClick={() => void handleSaveAll()}
              className={`h-8 px-3 text-xs active:scale-[0.98] ${
                savedFlashKey === 'all'
                  ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                  : 'oa-btn-brand disabled:opacity-50'
              }`}
            >
              {savingKey === 'all' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : savedFlashKey === 'all' ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>
                {savingKey === 'all' ? '保存中...' : savedFlashKey === 'all' ? '已保存' : '保存全部'}
              </span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="space-y-4" aria-busy="true" aria-label="规则配置加载中">
            {[1, 2].map((i) => (
              <div key={i} className="rounded-xl border border-[#DCE4F0] bg-white p-5">
                <div className="mb-4 flex items-center justify-between">
                  <span className="oa-skeleton h-4 w-36 rounded" />
                  <span className="oa-skeleton h-7 w-24 rounded-lg" />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <span className="oa-skeleton h-9 rounded-lg" />
                  <span className="oa-skeleton h-9 rounded-lg" />
                  <span className="oa-skeleton h-9 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : (
        <div className="space-y-4">
          <AnimatePresence mode="popLayout">
            {showDelivery && (
              <motion.div
                key="sec-delivery"
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <SurfaceCard
                  title="PMP 交付与测试规则"
                  icon={<ClipboardCheck className="h-3.5 w-3.5" />}
                  tone="brand"
                  badge={dirtyMap.delivery ? '未保存' : `交付 ${deliveryRequiredCount}/14 · 测试 ${testRequiredCount}/10`}
                  badgeTone={dirtyMap.delivery ? 'amber' : 'brand'}
                  extra={
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setStageModalOpen(true)}
                        className="oa-btn-ghost h-7 px-2.5 text-[11.5px] text-[#2356D8]"
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        <span>配置交付阶段模板</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(savingKey)}
                        onClick={() => void handleSaveOne('delivery')}
                        className={`h-7 px-2.5 text-[11.5px] active:scale-[0.98] ${
                          savedFlashKey === 'delivery'
                            ? 'inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                            : 'oa-btn-brand disabled:opacity-50'
                        }`}
                      >
                        {savingKey === 'delivery' ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : savedFlashKey === 'delivery' ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Save className="h-3 w-3" />
                        )}
                        <span>{savedFlashKey === 'delivery' ? '已保存' : '保存交付规则'}</span>
                      </button>
                    </div>
                  }
                >
                  <div className="divide-y divide-[#EDF2F7] text-xs">
                    {/* KCP 级别 + 复核审批开关 */}
                    <div className="grid grid-cols-1 gap-5 pb-4 lg:grid-cols-2">
                      <div>
                        <div className="mb-2 font-semibold text-slate-800">KCP 必填项目级别</div>
                        <div className="flex flex-wrap gap-2">
                          {GRADE_OPTIONS.map((grade) => {
                            const active = deliveryRules.kcpRequiredGrades.includes(grade);
                            return (
                              <button
                                key={grade}
                                type="button"
                                aria-pressed={active} onClick={() => toggleKcpGrade(grade)}
                                className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 font-semibold transition ${
                                  active
                                    ? 'border-[#2356D8] bg-[#EEF3FF] text-[#1D46B8]'
                                    : 'border-[#DCE4F0] bg-white text-slate-600 hover:border-slate-300'
                                }`}
                              >
                                <span
                                  className={`flex h-3.5 w-3.5 items-center justify-center rounded ${
                                    active ? 'bg-[#2356D8] text-white' : 'border border-slate-300 bg-white'
                                  }`}
                                >
                                  {active && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                                </span>
                                <span>{grade} 级</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4 lg:border-l lg:border-[#EDF2F7] lg:pl-5">
                        <div>
                          <div className="font-semibold text-slate-800">复核前强制审批</div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            进入「推送」阶段前须通过交付复核审批
                          </div>
                        </div>
                        <SpringSwitch
                          size="md"
                          checked={deliveryRules.requireReviewApprovalBeforePush}
                          onChange={(checked) =>
                            updateDelivery((prev) => ({
                              ...prev,
                              requireReviewApprovalBeforePush: checked,
                            }))
                          }
                          ariaLabel="复核前强制审批"
                        />
                      </div>
                    </div>

                    {/* 定级金额门槛 */}
                    <div className="py-4">
                      <div className="mb-2.5 font-semibold text-slate-800">项目定级金额门槛（万元）</div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {(
                          [
                            ['ss', 'SS 级门槛'],
                            ['s', 'S 级门槛'],
                            ['a', 'A 级门槛'],
                          ] as const
                        ).map(([key, label]) => (
                          <div key={key} className="flex items-center gap-2">
                            <span className="w-20 shrink-0 text-slate-600">{label}</span>
                            <div className="relative flex-1">
                              <input
                                type="number"
                                min={1}
                                value={deliveryRules.gradeThresholdsWan[key]}
                                onChange={(e) => {
                                  const val = Math.max(1, Number(e.target.value) || 0);
                                  updateDelivery((prev) => ({
                                    ...prev,
                                    gradeThresholdsWan: { ...prev.gradeThresholdsWan, [key]: val },
                                  }));
                                }}
                                className="oa-input h-8 pr-8 tabular-nums"
                              />
                              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                万
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 高 / 阻塞风险自动传阅岗位 */}
                    <div className="py-4">
                      <div className="mb-2 font-semibold text-slate-800">高 / 阻塞风险传阅岗位</div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {deliveryRules.riskNoticeTitles.map((title) => (
                          <span
                            key={title}
                            className="inline-flex items-center gap-1 rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 py-1 text-[11.5px] font-medium text-[#1D46B8]"
                          >
                            <span>{title}</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateDelivery((prev) => ({
                                  ...prev,
                                  riskNoticeTitles: prev.riskNoticeTitles.filter((t) => t !== title),
                                }))
                              }
                              className="rounded-full p-0.5 hover:bg-white/70"
                              aria-label={`移除${title}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            value={newRiskTitle}
                            onChange={(e) => setNewRiskTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                                e.preventDefault();
                                addRiskTitle();
                              }
                            }}
                            placeholder="新增岗位名称"
                            className="oa-input h-7 w-32 text-[11.5px]"
                          />
                          <button
                            type="button"
                            onClick={addRiskTitle}
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE4F0] bg-white px-2 text-[11px] font-medium text-slate-700 hover:border-[#2356D8] hover:text-[#2356D8]"
                          >
                            <Plus className="h-3 w-3" />
                            <span>添加</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* 交付 14 项与测试 10 项必检清单 */}
                    <div className="pt-4">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="font-semibold text-slate-800">必检清单项维护</div>
                        <SegmentedTabs
                          layoutId="delivery-checklist-tab"
                          value={checklistTab}
                          onChange={(v) => setChecklistTab(v as 'delivery' | 'test')}
                          options={[
                            {
                              value: 'delivery',
                              label: '交付清单',
                              count: deliveryRules.deliveryChecklist.length,
                            },
                            {
                              value: 'test',
                              label: '测试清单',
                              count: deliveryRules.testChecklist.length,
                            },
                          ]}
                        />
                      </div>

                      <div className="divide-y divide-[#EDF2F7] border-t border-[#EDF2F7]">
                        {activeChecklist.map((item, idx) => (
                          <div
                            key={item.key}
                            className="flex flex-wrap items-center gap-2.5 py-2 sm:flex-nowrap"
                          >
                            <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5">
                              <input
                                type="checkbox"
                                checked={item.required}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  updateDelivery((prev) => {
                                    const field =
                                      checklistTab === 'delivery'
                                        ? 'deliveryChecklist'
                                        : 'testChecklist';
                                    return {
                                      ...prev,
                                      [field]: prev[field].map((row, i) =>
                                        i === idx ? { ...row, required: checked } : row
                                      ),
                                    };
                                  });
                                }}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-[#2356D8]"
                              />
                              <span className="w-7 text-[11px] tabular-nums text-slate-400">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                            </label>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${STAGE_BADGE_CLASS[item.stage]}`}
                            >
                              {item.stage}
                            </span>
                            <input
                              value={item.label}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateDelivery((prev) => {
                                  const field =
                                    checklistTab === 'delivery'
                                      ? 'deliveryChecklist'
                                      : 'testChecklist';
                                  return {
                                    ...prev,
                                    [field]: prev[field].map((row, i) =>
                                      i === idx ? { ...row, label: val } : row
                                    ),
                                  };
                                });
                              }}
                              className={`oa-input h-8 flex-1 text-xs ${
                                item.required ? 'text-slate-900' : 'text-slate-400 line-through'
                              }`}
                            />
                            <span className="hidden shrink-0 font-mono text-[10.5px] text-slate-400 md:inline">
                              {item.key}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </SurfaceCard>
              </motion.div>
            )}

            {showTicket && (
              <motion.div
                key="sec-serviceticket"
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <SurfaceCard
                  title="400 与 MSP 工单 SLA 规则"
                  icon={<Headphones className="h-3.5 w-3.5" />}
                  tone="teal"
                  badge={dirtyMap.serviceticket ? '未保存' : `快捷回复 ${ticketRules.quickReplies.length} 条`}
                  badgeTone={dirtyMap.serviceticket ? 'amber' : 'teal'}
                  extra={
                    <button
                      type="button"
                      disabled={Boolean(savingKey)}
                      onClick={() => void handleSaveOne('serviceticket')}
                      className={`h-7 px-2.5 text-[11.5px] active:scale-[0.98] ${
                        savedFlashKey === 'serviceticket'
                          ? 'inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                          : 'oa-btn-brand disabled:opacity-50'
                      }`}
                    >
                      {savingKey === 'serviceticket' ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : savedFlashKey === 'serviceticket' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Save className="h-3 w-3" />
                      )}
                      <span>{savedFlashKey === 'serviceticket' ? '已保存' : '保存 SLA 规则'}</span>
                    </button>
                  }
                >
                  <div className="divide-y divide-[#EDF2F7] text-xs">
                    {/* SLA 时限表 */}
                    <div className="pb-4">
                      <div className="mb-2.5 font-semibold text-slate-800">紧急度 SLA 时限</div>
                      <div className="overflow-x-auto">
                        <table className="oa-table w-full min-w-[560px] text-xs">
                          <thead>
                            <tr>
                              <th className="py-2 pl-2 pr-3 text-left">紧急度</th>
                              <th className="px-3 py-2 text-left">首次响应时限（分钟）</th>
                              <th className="px-3 py-2 text-left">工单解决时限（小时）</th>
                            </tr>
                          </thead>
                          <tbody>
                            {ticketRules.slaByPriority.map((item, idx) => (
                              <tr key={item.priority} className="border-t border-[#EDF2F7]">
                                <td className="py-2.5 pl-2 pr-3">
                                  <span
                                    className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${PRIORITY_TONE_CLASS[item.priority]}`}
                                  >
                                    {item.priority}
                                  </span>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="relative max-w-[160px]">
                                    <input
                                      type="number"
                                      min={1}
                                      value={item.responseMinutes}
                                      onChange={(e) => {
                                        const val = Math.max(1, Number(e.target.value) || 1);
                                        updateTicket((prev) => ({
                                          ...prev,
                                          slaByPriority: prev.slaByPriority.map((row, i) =>
                                            i === idx ? { ...row, responseMinutes: val } : row
                                          ),
                                        }));
                                      }}
                                      className="oa-input h-8 pr-11 tabular-nums"
                                    />
                                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                      分钟
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="relative max-w-[160px]">
                                    <input
                                      type="number"
                                      min={1}
                                      step="0.5"
                                      value={item.resolveHours}
                                      onChange={(e) => {
                                        const val = Math.max(0.5, Number(e.target.value) || 1);
                                        updateTicket((prev) => ({
                                          ...prev,
                                          slaByPriority: prev.slaByPriority.map((row, i) =>
                                            i === idx ? { ...row, resolveHours: val } : row
                                          ),
                                        }));
                                      }}
                                      className="oa-input h-8 pr-11 tabular-nums"
                                    />
                                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                      小时
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* 默认处理人 & 维保临期提醒天数 */}
                    <div className="grid grid-cols-1 gap-4 py-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block font-semibold text-slate-800">
                          默认处理人
                        </label>
                        <select
                          value={ticketRules.defaultAssigneeId || ticketRules.defaultAssigneeName}
                          onChange={(e) => {
                            const val = e.target.value;
                            const found = staff.find((s) => s.id === val || s.name === val);
                            updateTicket((prev) => ({
                              ...prev,
                              defaultAssigneeId: found?.id || '',
                              defaultAssigneeName: found?.name || val,
                            }));
                          }}
                          className="oa-input h-8"
                        >
                          <option value="">
                            {staffLoading ? '员工列表加载中...' : '请选择默认处理人'}
                          </option>
                          {staff.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.name} · {emp.deptName}（{emp.title}）
                            </option>
                          ))}
                          {ticketRules.defaultAssigneeName &&
                            !staff.some(
                              (s) =>
                                s.id === ticketRules.defaultAssigneeId ||
                                s.name === ticketRules.defaultAssigneeName
                            ) && (
                              <option value={ticketRules.defaultAssigneeId || ticketRules.defaultAssigneeName}>
                                {ticketRules.defaultAssigneeName}
                              </option>
                            )}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1.5 block font-semibold text-slate-800">
                          维保临期提醒天数
                        </label>
                        <div className="relative max-w-[220px]">
                          <input
                            type="number"
                            min={1}
                            max={365}
                            value={ticketRules.warrantyNoticeDays}
                            onChange={(e) =>
                              updateTicket((prev) => ({
                                ...prev,
                                warrantyNoticeDays: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="oa-input h-8 pr-9 tabular-nums"
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            天
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 故障分类与 MSP 分类 */}
                    <div className="grid grid-cols-1 gap-5 py-4 lg:grid-cols-2">
                      <div>
                        <div className="mb-2 font-semibold text-slate-800">400 故障分类</div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ticketRules.categories.map((cat) => (
                            <span
                              key={cat}
                              className="inline-flex items-center gap-1 rounded-full border border-[#DCE4F0] bg-[#F7F9FC] px-2.5 py-1 text-[11.5px] font-medium text-slate-700"
                            >
                              <span>{cat}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateTicket((prev) => ({
                                    ...prev,
                                    categories: prev.categories.filter((c) => c !== cat),
                                  }))
                                }
                                className="text-slate-400 hover:text-[#DC2626]"
                                aria-label={`移除${cat}`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              value={newFaultCategory}
                              onChange={(e) => setNewFaultCategory(e.target.value)}
                              onKeyDown={(e) => {
                                if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                                  e.preventDefault();
                                  addTagItem('categories', newFaultCategory, () => setNewFaultCategory(''));
                                }
                              }}
                              placeholder="新增故障分类"
                              className="oa-input h-7 w-32 text-[11.5px]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                addTagItem('categories', newFaultCategory, () => setNewFaultCategory(''))
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE4F0] bg-white px-2 text-[11px] font-medium text-slate-700 hover:border-[#2356D8] hover:text-[#2356D8]"
                            >
                              <Plus className="h-3 w-3" />
                              <span>添加</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="lg:border-l lg:border-[#EDF2F7] lg:pl-5">
                        <div className="mb-2 font-semibold text-slate-800">MSP 服务分类</div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ticketRules.mspCategories.map((cat) => (
                            <span
                              key={cat}
                              className="inline-flex items-center gap-1 rounded-full border border-cyan-200 bg-cyan-50/70 px-2.5 py-1 text-[11.5px] font-medium text-[#0E7490]"
                            >
                              <span>{cat}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateTicket((prev) => ({
                                    ...prev,
                                    mspCategories: prev.mspCategories.filter((c) => c !== cat),
                                  }))
                                }
                                className="text-cyan-600/70 hover:text-[#DC2626]"
                                aria-label={`移除${cat}`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              value={newMspCategory}
                              onChange={(e) => setNewMspCategory(e.target.value)}
                              onKeyDown={(e) => {
                                if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                                  e.preventDefault();
                                  addTagItem('mspCategories', newMspCategory, () => setNewMspCategory(''));
                                }
                              }}
                              placeholder="新增 MSP 分类"
                              className="oa-input h-7 w-32 text-[11.5px]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                addTagItem('mspCategories', newMspCategory, () => setNewMspCategory(''))
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#DCE4F0] bg-white px-2 text-[11px] font-medium text-slate-700 hover:border-[#2356D8] hover:text-[#2356D8]"
                            >
                              <Plus className="h-3 w-3" />
                              <span>添加</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 快捷回复话术 */}
                    <div className="pt-4">
                      <div className="mb-2.5 font-semibold text-slate-800">企微快捷回复文案</div>
                      <div className="space-y-2">
                        {ticketRules.quickReplies.map((reply, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <span className="w-6 shrink-0 text-right font-mono text-[11px] tabular-nums text-slate-400">
                              {idx + 1}.
                            </span>
                            <input
                              value={reply}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateTicket((prev) => ({
                                  ...prev,
                                  quickReplies: prev.quickReplies.map((r, i) => (i === idx ? val : r)),
                                }));
                              }}
                              className="oa-input h-8 flex-1 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateTicket((prev) => ({
                                  ...prev,
                                  quickReplies: prev.quickReplies.filter((_, i) => i !== idx),
                                }))
                              }
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                              aria-label="删除快捷回复"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                        <div className="flex items-center gap-2 pt-1">
                          <span className="w-6 shrink-0" />
                          <input
                            value={newQuickReply}
                            onChange={(e) => setNewQuickReply(e.target.value)}
                            onKeyDown={(e) => {
                              if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                                e.preventDefault();
                                addQuickReply();
                              }
                            }}
                            placeholder="输入新快捷回复文案，按回车添加"
                            className="oa-input h-8 flex-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={addQuickReply}
                            className="oa-btn-ghost h-8 shrink-0 px-3 text-xs"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>新增</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </SurfaceCard>
              </motion.div>
            )}

            {showCrm && (
              <motion.div
                key="sec-crm"
                layout
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <SurfaceCard
                  title={IS_DMP ? '客户 / 线索与渠道规则' : '客户与线索规则'}
                  icon={<Users className="h-3.5 w-3.5" />}
                  tone="emerald"
                  badge={dirtyMap.crm ? '未保存' : IS_DMP ? `${crmRules.channelRebateRates.length} 级返点政策` : `回收 ${crmRules.leadRecycleDays} 天`}
                  badgeTone={dirtyMap.crm ? 'amber' : 'emerald'}
                  extra={
                    <button
                      type="button"
                      disabled={Boolean(savingKey)}
                      onClick={() => void handleSaveOne('crm')}
                      className={`h-7 px-2.5 text-[11.5px] active:scale-[0.98] ${
                        savedFlashKey === 'crm'
                          ? 'inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-[#0F8A5F]'
                          : 'oa-btn-brand disabled:opacity-50'
                      }`}
                    >
                      {savingKey === 'crm' ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : savedFlashKey === 'crm' ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Save className="h-3 w-3" />
                      )}
                      <span>{savedFlashKey === 'crm' ? '已保存' : IS_DMP ? '保存渠道规则' : '保存客户规则'}</span>
                    </button>
                  }
                >
                  <div className="divide-y divide-[#EDF2F7] text-xs">
                    {/* 预警与回收天数 */}
                    <div className="grid grid-cols-1 gap-4 pb-4 sm:grid-cols-3">
                      <div>
                        <label className="mb-1.5 block font-semibold text-slate-800">
                          沉默客户预警天数
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min={1}
                            value={crmRules.customerSilenceDays}
                            onChange={(e) =>
                              updateCrm((prev) => ({
                                ...prev,
                                customerSilenceDays: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="oa-input h-8 pr-9 tabular-nums"
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            天
                          </span>
                        </div>
                      </div>

                      <div>
                        <label className="mb-1.5 block font-semibold text-slate-800">
                          线索超期回收天数
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min={1}
                            value={crmRules.leadRecycleDays}
                            onChange={(e) =>
                              updateCrm((prev) => ({
                                ...prev,
                                leadRecycleDays: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="oa-input h-8 pr-9 tabular-nums"
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            天
                          </span>
                        </div>
                      </div>

                      {IS_DMP && (
                      <div>
                        <label className="mb-1.5 block font-semibold text-slate-800">
                          渠道未回访预警天数
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min={1}
                            value={crmRules.channelInactiveWarnDays}
                            onChange={(e) =>
                              updateCrm((prev) => ({
                                ...prev,
                                channelInactiveWarnDays: Math.max(1, Number(e.target.value) || 1),
                              }))
                            }
                            className="oa-input h-8 pr-9 tabular-nums"
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            天
                          </span>
                        </div>
                      </div>
                      )}
                    </div>

                    {/* 3 级渠道返点与授信配置 */}
                    {IS_DMP && (
                    <div className="pt-4">
                      <div className="mb-2.5 font-semibold text-slate-800">
                        渠道等级返点、目标额与授信账期
                      </div>
                      <div className="overflow-x-auto">
                        <table className="oa-table w-full min-w-[560px] text-xs">
                          <thead>
                            <tr>
                              <th className="py-2 pl-2 pr-3 text-left">渠道等级</th>
                              <th className="px-3 py-2 text-left">阶梯返点比例（%）</th>
                              <th className="px-3 py-2 text-left">默认年目标（万元）</th>
                              <th className="px-3 py-2 text-left">默认授信账期（天）</th>
                            </tr>
                          </thead>
                          <tbody>
                            {crmRules.channelRebateRates.map((tier, idx) => (
                              <tr key={tier.level} className="border-t border-[#EDF2F7]">
                                <td className="py-2.5 pl-2 pr-3 font-semibold text-slate-900">
                                  {tier.level}
                                </td>
                                <td className="px-3 py-2">
                                  <div className="relative max-w-[140px]">
                                    <input
                                      type="number"
                                      min={0}
                                      max={50}
                                      step="0.5"
                                      value={tier.rebatePct}
                                      onChange={(e) => {
                                        const val = Math.max(0, Number(e.target.value) || 0);
                                        updateCrm((prev) => ({
                                          ...prev,
                                          channelRebateRates: prev.channelRebateRates.map((r, i) =>
                                            i === idx ? { ...r, rebatePct: val } : r
                                          ),
                                        }));
                                      }}
                                      className="oa-input h-8 pr-7 tabular-nums"
                                    />
                                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                      %
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="relative max-w-[150px]">
                                    <input
                                      type="number"
                                      min={10}
                                      step="50"
                                      value={tier.defaultTargetWan}
                                      onChange={(e) => {
                                        const val = Math.max(10, Number(e.target.value) || 10);
                                        updateCrm((prev) => ({
                                          ...prev,
                                          channelRebateRates: prev.channelRebateRates.map((r, i) =>
                                            i === idx ? { ...r, defaultTargetWan: val } : r
                                          ),
                                        }));
                                      }}
                                      className="oa-input h-8 pr-10 tabular-nums"
                                    />
                                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                      万元
                                    </span>
                                  </div>
                                </td>
                                <td className="px-3 py-2">
                                  <div className="relative max-w-[140px]">
                                    <input
                                      type="number"
                                      min={0}
                                      step="15"
                                      value={tier.creditDays}
                                      onChange={(e) => {
                                        const val = Math.max(0, Number(e.target.value) || 0);
                                        updateCrm((prev) => ({
                                          ...prev,
                                          channelRebateRates: prev.channelRebateRates.map((r, i) =>
                                            i === idx ? { ...r, creditDays: val } : r
                                          ),
                                        }));
                                      }}
                                      className="oa-input h-8 pr-8 tabular-nums"
                                    />
                                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                                      天
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                    )}
                  </div>
                </SurfaceCard>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        )}
      </div>

      <DeliveryStageTemplateModal
        open={stageModalOpen}
        onClose={() => setStageModalOpen(false)}
        {...stageTemplateProps}
        onNotify={(msg, type) => pushToast(msg, type)}
      />
    </div>
  );
};
