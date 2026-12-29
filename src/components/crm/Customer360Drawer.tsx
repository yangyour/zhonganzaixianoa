import { copyText } from '@/utils/copyText';
import { ServiceEntitlementPanel } from '@/components/consign/ServiceEntitlementPanel';
import { isRemoteApiMode } from '@/services/api/auth.api';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { Input, InputNumber, Popconfirm, Select } from 'antd';
import {
  Activity,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  FileDown,
  FileText,
  Globe,
  HeartPulse,
  KeyRound,
  Loader2,
  Plus,
  ReceiptText,
  ShieldAlert,
  Star,
  Target,
  Trash2,
} from 'lucide-react';
import {
  createClientSpaceGrant,
  listClientSpaceGrants,
  revokeClientSpaceGrant,
  type ClientSpaceGrantResult,
} from '@/services/api/clientSpace.api';
import { QrMatrixSvg } from '@/components/common/QrMatrixSvg';
import {
  computeCustomerHealth,
  downloadAnnualServiceReportPdf,
  extractCustomerTaxBilling,
} from '@/services/api/portalRenewUpgrade.api';
import type { EChartsOption } from 'echarts';
import { Drawer } from '@/components/common/Drawer';
import {
  EChart,
  OA_CHART_COLORS,
  createRichAxisTooltip,
  vGradient,
} from '@/components/common/EChart';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import {
  IronTriangleBadge,
  KeyProjectBadge,
  MspBadge,
} from '@/components/common/VisualBadges';
import { maskAmount, maskPhone } from '@/components/common/PermissionGuard';
import {
  DecisionTreeOrgChart,
  type DecisionContactNode,
} from '@/components/ui/DecisionTreeOrgChart';
import { AmountCell, CodeChip } from '@/components/ui/TableKit';
import { RingGauge } from '@/components/ui/DataVizKit';
import { AvatarChip, FormattedMetricValue, ProgressBar } from '@/components/ui/StripeKit';
import { useViewport } from '@/hooks/useViewport';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import {
  customerApi,
  getCustomerCreditCode,
  maskCreditCode,
  safeNumber,
  safePercent,
  businessMonth, periodKey, customerPeriod, listCustomerStaff, setCustomerFollow,
  type RemoteCustomerRecord, type CustomerStaff, type CustomerOpPeriod,
  type Customer360Payload,
} from '@/services/api/customer.api';
import {
  create400Ticket as submit400Ticket,
  dispatchMspTicket as submitMspTicket,
  getCustomerServiceHistory,
  makeIdempotencyKey,
  type CustomerServiceHistory,
} from '@/services/api/serviceTicket.api';
import type { CustomerContactItem, CustomerRecord, MspSyncedTicket } from '@/types/oa';

interface Customer360DrawerProps {
  customerId: string | null;
  initialCustomer?: CustomerRecord | null;
  onClose: () => void;
  onOpenProject?: (projectId: string) => void;
  onUpdated?: () => void;
}

type MainTabKey =
  | 'main'
  | 'projects'
  | 'forecast'
  | 'contracts'
  | 'tests'
  | 'delivery'
  | 'service'
  | 'assets'
  | 'reports';

type MainSubTabKey = 'info' | 'contacts' | 'target' | 'expense';

const ROLE_OPTIONS: { value: NonNullable<CustomerContactItem['decisionRole']>; label: string }[] = [
  { value: '最终决策', label: '最终决策' },
  { value: '商务决策', label: '商务决策' },
  { value: '选型决策', label: '选型决策' },
  { value: '商务评估', label: '商务评估' },
  { value: '选型评估', label: '选型评估' },
  { value: '普通参与', label: '普通参与' },
];

const STANCE_OPTIONS: { value: NonNullable<CustomerContactItem['stance']>; label: string }[] = [
  { value: '教练', label: '教练' },
  { value: '支持者', label: '支持者' },
  { value: '中立者', label: '中立' },
  { value: '反对者', label: '反对者' },
];

const ADMISSION_OPTIONS = [
  { value: '金额阈值准入（年度产值/目标达标）', label: '金额阈值准入（年度产值/目标达标）' },
  { value: '战略标杆客户特批（经板块审核）', label: '战略标杆客户特批（经板块审核）' },
  { value: '高潜复购客户重点渗透', label: '高潜复购客户重点渗透' },
];

const MSP_CATEGORY_OPTIONS: { value: MspSyncedTicket['category']; label: string }[] = [
  { value: '威胁处置', label: '威胁处置' },
  { value: '漏洞修复', label: '漏洞修复' },
  { value: '驻场/远程巡检', label: '驻场/远程巡检' },
  { value: '安全策略变更', label: '安全策略变更' },
  { value: '重保值守', label: '重保值守' },
];

const MSP_SEVERITY_OPTIONS: { value: MspSyncedTicket['severity']; label: string }[] = [
  { value: '紧急', label: '紧急' },
  { value: '高危', label: '高危' },
  { value: '中危', label: '中危' },
  { value: '常规', label: '常规' },
];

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

export const Customer360Drawer: React.FC<Customer360DrawerProps> = props => {
  const { user } = useOAStore();
  return <CustomerDetail key={`${user?.id}/${props.customerId}`} {...props} />;
};

const CustomerDetail: React.FC<Customer360DrawerProps> = ({
  customerId,
  initialCustomer = null,
  onClose,
  onOpenProject,
  onUpdated,
}) => {
  const navigate = useNavigate();
  const { isMobile, isDesktop } = useViewport();
  const mainTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const {
    customers,
    methodologyConfig,
    updateCustomer,
    addCustomerContact,
    toggleCustomerFollow,
    user,
    create400Ticket,
    promoteCustomersToIronTriangle,
    updateKaClientTarget,
    dispatchMspTicket,
    hasPermission,
    isFeatureEnabled,
    pushToast,
  } = useOAStore();

  // 默认收起经营概览，确保 1440×900 首屏完整呈现主体内容与决策链关系图
  const [showMetrics, setShowMetrics] = useState(false);
  const [remote360, setRemote360] = useState<Customer360Payload | null>(null);
  const [periodFilter, setPeriodFilter] = useState<CustomerOpPeriod>('year');
  const [mainTab, setMainTab] = useState<MainTabKey>('main');
  const [mainSubTab, setMainSubTab] = useState<MainSubTabKey>('info');
  const [projectTrack, setProjectTrack] = useState<'sales' | 'renewal'>('sales');
  const [salesFilter, setSalesFilter] = useState<'全部' | '跟单中' | '签约' | '丢单'>('全部');
  const [renewWindow, setRenewWindow] = useState<'全部' | '30天' | '60天' | '90天'>('全部');
  const [renewPhase, setRenewPhase] = useState<'全部' | '当前商机' | '历史续约' | '未来商机'>('全部');
  const [contactStatusFilter, setContactStatusFilter] = useState<'全部' | '在职' | '离职'>('全部');
  const [assetBrandFilter, setAssetBrandFilter] = useState<string>('全部');

  // 快捷新增联系人条
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [ctName, setCtName] = useState('');
  const [ctDept, setCtDept] = useState('');
  const [ctTitle, setCtTitle] = useState('');
  const [ctRole, setCtRole] = useState<NonNullable<CustomerContactItem['decisionRole']>>('选型决策');
  const [ctStance, setCtStance] = useState<NonNullable<CustomerContactItem['stance']>>('支持者');
  const [ctPhone, setCtPhone] = useState('');
  const [ctParentId, setCtParentId] = useState('');

  const [ticket400Open, setTicket400Open] = useState(false);
  const [ticket400Title, setTicket400Title] = useState('');
  const [ticket400Note, setTicket400Note] = useState('');

  const [mspDispatchOpen, setMspDispatchOpen] = useState(false);
  const [mspTitle, setMspTitle] = useState('');
  const [mspCategory, setMspCategory] = useState<MspSyncedTicket['category']>('威胁处置');
  const [mspSeverity, setMspSeverity] = useState<MspSyncedTicket['severity']>('高危');

  const [targetEditOpen, setTargetEditOpen] = useState(false);
  const [targetDraft, setTargetDraft] = useState<number | null>(null);
  const [ironModalOpen, setIronModalOpen] = useState(false);
  const [ironPreSalesDraft, setIronPreSalesDraft] = useState('');
  const [ironAfterSalesDraft, setIronAfterSalesDraft] = useState('');
  const [ironNoteDraft, setIronNoteDraft] = useState(ADMISSION_OPTIONS[0].value);
  const [downloadingAnnualReport, setDownloadingAnnualReport] = useState(false);
  const [reportDownloaded, setReportDownloaded] = useState(false);
  const [spaceModalOpen, setSpaceModalOpen] = useState(false);
  const [spaceGrants, setSpaceGrants] = useState<ClientSpaceGrantResult[]>([]);
  const [spaceLoading, setSpaceLoading] = useState(false);
  const [spaceIssuing, setSpaceIssuing] = useState(false);
  const [spaceContactId, setSpaceContactId] = useState('');
  const [spacePhoneTail, setSpacePhoneTail] = useState('');
  const [spaceExpiresDays, setSpaceExpiresDays] = useState<number>(90);
  const [spaceLatestGrant, setSpaceLatestGrant] = useState<ClientSpaceGrantResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const reportTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      if (reportTimerRef.current) window.clearTimeout(reportTimerRef.current);
    };
  }, []);

  const copyFieldValue = async (key: string, text: string, label: string) => {
    if (!text) return;
    try {
      await copyText(text);
    } catch {
      pushToast('复制失败，请手动复制', 'warning');
      return;
    }
    setCopiedKey(key);
    pushToast(`已复制${label}`, 'info');
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey((cur) => (cur === key ? null : cur));
    }, 1800);
  };

  const storeCustomer: CustomerRecord | null = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const remoteService = isRemoteApiMode();
  const customer: RemoteCustomerRecord | null = remoteService
    ? remote360?.customer ?? null
    : initialCustomer ?? storeCustomer;
  const month = customer?.performance?.month ?? businessMonth();
  const year = Number(month.slice(0, 4));
  const [following, setFollowing] = useState(false);

  const handleOpenProject = (projectId: string) => {
    if (onOpenProject) {
      onOpenProject(projectId);
      return;
    }
    onClose();
    navigate(`/application/sales/projectManage?open=${encodeURIComponent(projectId)}`);
  };

  const canUnmaskPhone = hasPermission('field:unmaskPhone');
  const canUnmaskAmount = hasPermission('field:unmaskAmount') && (!remoteService || !!customer?.performance);

  const salesProjectsEnabled = isFeatureEnabled('sales.projects') && (!remoteService || !!remote360?.projects);
  const renewalEnabled = isFeatureEnabled('operation.renewal') && (!remoteService || !!remote360?.renewals);
  const contractsEnabled = isFeatureEnabled('commerce.salesContract');
  const deliveryEnabled = isFeatureEnabled('consign.pmpDelivery');
  const ticket400Enabled = isFeatureEnabled('consign.ticket400');
  const mspEnabled = isFeatureEnabled('integration.msp') && (!remoteService || ticket400Enabled);
  const serviceCustomerId = ticket400Enabled && customerId && remote360?.customer?.id === customerId
    ? customerId : null;
  const [serviceHistory, setServiceHistory] = useState<CustomerServiceHistory | null>(null);
  const [serviceError, setServiceError] = useState('');
  const [serviceRefresh, setServiceRefresh] = useState(0);
  const [dispatching, setDispatching] = useState(false);
  const mspRequestKey = useMemo(() => makeIdempotencyKey('msp'), [customerId, mspTitle, mspCategory, mspSeverity]);
  const service = serviceHistory?.customerId === serviceCustomerId ? serviceHistory : null;
  const serviceReady = !remoteService || !!service;

  useEffect(() => {
    setTicket400Open(false);
    setMspDispatchOpen(false);
    setTicket400Title('');
    setTicket400Note('');
    setMspTitle('');
    setMspCategory('威胁处置');
    setMspSeverity('高危');
  }, [customerId]);

  useEffect(() => {
    setServiceHistory(null);
    setServiceError('');
    if (!remoteService || !serviceCustomerId) return;
    const controller = new AbortController();
    getCustomerServiceHistory(serviceCustomerId, mspEnabled, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setServiceHistory(result);
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setServiceError(error instanceof Error && error.message.includes('403')
          ? '无权查看该客户的服务记录' : '服务记录加载失败');
      });
    return () => controller.abort();
  }, [remoteService, serviceCustomerId, mspEnabled, serviceRefresh]);
  const assetsEnabled = isFeatureEnabled('basics.asset');
  const reportsEnabled = isFeatureEnabled('synergy.dailyReport');
  const targetEnabled = isFeatureEnabled('target.management');
  const expenseEnabled = isFeatureEnabled('synergy.expense');
  const ironTriangleEnabled = isFeatureEnabled('sales.ironTriangle');
  const erpEnabled = isFeatureEnabled('integration.erpFinance');

  // 切换客户时拉取远端真实 360 档案（GET /api/v1/customers/:id/360）并重置局部态
  useEffect(() => {
    if (!customerId) {
      setRemote360(null);
      return;
    }
    setShowMetrics(false);
    setRemote360(null);
    setMainTab('main');
    setMainSubTab('info');
    setProjectTrack('sales');
    setSalesFilter('全部');
    setRenewWindow('全部');
    setRenewPhase('全部');
    setContactStatusFilter('全部');
    setAssetBrandFilter('全部');
    setAddContactOpen(false);

    const controller = new AbortController();
    void customerApi
      .getCustomer360(customerId, {
        fallback: remoteService ? undefined : { customer: initialCustomer ?? storeCustomer },
        signal: controller.signal,
      })
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote' && res.data?.customer?.id === customerId) {
          setRemote360(res.data);
        } else if (isRemoteApiMode()) {
          pushToast('无法查看该客户档案', 'warning');
          onClose();
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          pushToast('客户档案加载失败', 'warning');
          onClose();
        }
      });
    return () => controller.abort();
  }, [customerId]);

  const relatedProjects = remote360?.projects ?? [];
  const relatedRenewals = remote360?.renewals ?? [];
  const relatedContracts = remote360?.contracts ?? [];
  const relatedDeliveries = remote360?.deliveries ?? [];
  const relatedTests = remote360?.tests ?? [];
  const relatedExpenses = remote360?.expenses ?? [];
  const related400 = service?.tickets ?? [];
  const relatedMsp = service?.msp ?? [];
  const relatedAssets = remote360?.assets ?? [];
  const relatedReports = remote360?.reports ?? [];
  const key = periodKey(month, periodFilter);
  const inPeriod = (date?: string) => !!date && /^\d{4}-\d{2}/.test(date) &&
    periodKey(date.slice(0, 7), periodFilter) === key;
  const signed = relatedContracts.filter(c => c.signed && inPeriod(c.date));
  const active = relatedProjects.filter(p =>
    p.projectStatus === '跟单中' && p.stageSwitchOpen !== false && inPeriod(p.expectedSignDate)
  );
  const tickets = related400.filter(t => inPeriod(t.date));
  const msp = relatedMsp.filter(t => inPeriod(t.createdAt));
  const wan = (yuan: number) => Number((yuan / 10000).toFixed(4));
  const summary = {
    contractCount: signed.length,
    contractAmtWan: wan(signed.reduce((sum, c) => sum + safeNumber(c.amount), 0)),
    activePrjCount: active.length,
    activePrjWan: wan(active.reduce((sum, p) => sum + safeNumber(p.expectedAmount), 0)),
    receivedAmtWan: wan((remote360?.receipts ?? []).filter(r => inPeriod(r.date)).reduce((sum, r) => sum + r.amount, 0)),
    expenseWan: wan(relatedExpenses.filter(e => inPeriod(e.date)).reduce((sum, e) => sum + safeNumber(e.amount), 0)),
    serviceCount: tickets.length + msp.length,
    serviceHours: Number([...tickets, ...msp].reduce((sum, t) => sum + safeNumber(t.workHours), 0).toFixed(2)),
  };

  // 9 大关联子页签严格按 isFeatureEnabled(...) 动态裁剪（basic 版自动隐藏合同/测试/交付/400/资产，零死链）
  const availableTabs = useMemo(() => {
    const projectTabCount =
      relatedProjects.length + (renewalEnabled ? relatedRenewals.length : 0);
    const serviceTabCount =
      (ticket400Enabled ? related400.length : 0) + (mspEnabled ? relatedMsp.length : 0);

    const all: { key: MainTabKey; label: string; count?: number; enabled: boolean }[] = [
      { key: 'main', label: '主信息', enabled: true },
      { key: 'projects', label: '商机项目', count: projectTabCount, enabled: salesProjectsEnabled },
      {
        key: 'forecast',
        label: '销售预测',
        count: relatedProjects.filter((p) => p.projectStatus === '跟单中').length,
        enabled: salesProjectsEnabled,
      },
      {
        key: 'contracts',
        label: '销售合同',
        count: relatedContracts.length,
        enabled: contractsEnabled,
      },
      {
        key: 'tests',
        label: '项目测试',
        count: relatedTests.length,
        enabled: deliveryEnabled,
      },
      {
        key: 'delivery',
        label: '项目交付',
        count: relatedDeliveries.length,
        enabled: deliveryEnabled,
      },
      {
        key: 'service',
        label: mspEnabled ? '服务/MSP' : '客户服务',
        count: serviceReady ? serviceTabCount : undefined,
        enabled: ticket400Enabled || mspEnabled,
      },
      {
        key: 'assets',
        label: '客户资产',
        count: relatedAssets.length,
        enabled: assetsEnabled,
      },
      {
        key: 'reports',
        label: '工作明细',
        count: relatedReports.length,
        enabled: reportsEnabled,
      },
    ];
    return all.filter((t) => t.enabled);
  }, [
    salesProjectsEnabled,
    renewalEnabled,
    contractsEnabled,
    deliveryEnabled,
    ticket400Enabled,
    mspEnabled,
    assetsEnabled,
    reportsEnabled,
    relatedProjects,
    relatedRenewals.length,
    relatedContracts.length,
    relatedTests.length,
    relatedDeliveries.length,
    serviceReady,
    related400.length,
    relatedMsp.length,
    relatedAssets.length,
    relatedReports.length,
  ]);

  const availableMainSubTabs = useMemo(() => {
    const contactsCount = customer?.contacts?.length || 0;
    const all: { key: MainSubTabKey; label: string; enabled: boolean }[] = [
      { key: 'info', label: '企业档案与产值', enabled: true },
      { key: 'contacts', label: `联系人与决策树 (${contactsCount})`, enabled: true },
      { key: 'target', label: '年度业绩目标', enabled: targetEnabled },
      { key: 'expense', label: '费用报销', enabled: expenseEnabled },
    ];
    return all.filter((s) => s.enabled);
  }, [customer?.contacts?.length, targetEnabled, expenseEnabled]);

  // 套餐开关动态切换时，自动纠正失效页签，彻底杜绝死链与白屏
  useEffect(() => {
    if (!availableTabs.some((t) => t.key === mainTab)) {
      setMainTab('main');
    }
  }, [availableTabs, mainTab]);

  useEffect(() => {
    if (!availableMainSubTabs.some((s) => s.key === mainSubTab)) {
      setMainSubTab('info');
    }
  }, [availableMainSubTabs, mainSubTab]);

  useEffect(() => {
    if (!renewalEnabled && projectTrack === 'renewal') {
      setProjectTrack('sales');
    }
  }, [renewalEnabled, projectTrack]);

  // 只移动标签栏，避免切换时带动抽屉正文跳动。
  useEffect(() => {
    const active = mainTabRefs.current[mainTab];
    const sub = mainTab === 'main' ? subTabRefs.current[mainSubTab] : null;
    for (const button of [active, sub]) {
      const rail = button?.parentElement;
      if (!rail || !button || rail.scrollWidth <= rail.clientWidth) continue;
      const offset = button.getBoundingClientRect().left - rail.getBoundingClientRect().left;
      rail.scrollBy({
        left: offset + (button.offsetWidth - rail.clientWidth) / 2,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }
  }, [mainTab, mainSubTab, customer?.id]);

  const dynamicFeed = useMemo(() => {
    const events: {
      id: string;
      time: string;
      tag: string;
      text: string;
      amountSuffix?: string;
      operator: string;
    }[] = [];
    (remote360?.transfers || []).forEach((tr, idx) =>
      events.push({
        id: `tr-${idx}-${tr.createdAt}`,
        time: tr.createdAt,
        tag: '归属交接',
        text: `客户负责人由 ${tr.fromOwnerName || tr.fromOwnerId} 交接至 ${tr.toOwnerName || tr.toOwnerId}`,
        operator: tr.toOwnerName || tr.toOwnerId,
      })
    );
    related400.forEach(t => events.push({
      id: t.id, time: t.date, tag: t.ticketSource || t.subGroup || '服务工单',
      text: `${t.code} · ${t.title}`, operator: t.owner,
    }));
    relatedAssets.filter(a => a.serviceStart && a.serviceStart <= new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })).forEach(a => events.push({
      id: a.id, time: a.serviceStart, tag: '维保开始',
      text: `${a.productName} · ${a.snCode || a.gatewayId || a.contractCode}`, operator: '',
    }));
    if (mspEnabled) {
      relatedMsp.forEach((m) =>
        events.push({
          id: m.id,
          time: m.createdAt,
          tag: 'MSP工单',
          text: `${m.mspTicketNo || m.status} · ${m.title}`,
          operator: m.engineer,
        })
      );
    }
    if (contractsEnabled) {
      relatedContracts.forEach((c) => {
        const amtText = canUnmaskAmount
          ? `（¥${(safeNumber(c.amount, 0) / 10000).toFixed(1)}万）`
          : '（***）';
        events.push({
          id: c.id,
          time: c.date,
          tag: '销售合同',
          text: `新增合同 ${c.code}`,
          amountSuffix: amtText,
          operator: c.owner,
        });
      });
    }
    if (salesProjectsEnabled) {
      relatedProjects.forEach((p) =>
        events.push({
          id: p.id,
          time: p.lastFollowAt,
          tag: '商机项目',
          text: `${p.name}（${p.stage}）`,
          operator: p.salesOwner,
        })
      );
    }
    if (reportsEnabled) {
      relatedReports.forEach((r) =>
        events.push({
          id: r.id,
          time: r.date,
          tag: '工作日报',
          text: `${r.workType}：${r.result.slice(0, 32)}`,
          operator: r.owner,
        })
      );
    }
    return events.sort((a, b) => b.time.localeCompare(a.time)).slice(0, 12);
  }, [
    related400, relatedAssets, remote360?.transfers,
    mspEnabled,
    contractsEnabled,
    salesProjectsEnabled,
    reportsEnabled,
    canUnmaskAmount,
    relatedContracts,
    relatedMsp,
    relatedProjects,
    relatedReports,
  ]);

  const [staffState, setStaffState] = useState<'loading' | 'ready' | 'error'>('ready');
  const [staffRetry, setStaffRetry] = useState(0);
  const [savingAction, setSavingAction] = useState('');
  const saveAction = async (action: string, save: () => Promise<void>) => {
    if (savingAction) return;
    setSavingAction(action);
    try {
      await save();
    } catch {
      pushToast('保存失败，请重试', 'warning');
    } finally {
      setSavingAction('');
    }
  };
  const [staff, setStaff] = useState<CustomerStaff[]>([]);
  useEffect(() => {
    if (!remoteService || !ironModalOpen) return;
    const controller = new AbortController();
    setStaffState('loading');
    setStaff([]);
    listCustomerStaff(controller.signal).then((rows) => {
      if (controller.signal.aborted) return;
      setStaff(rows);
      setStaffState('ready');
    }).catch(() => {
      if (!controller.signal.aborted) setStaffState('error');
    });
    return () => controller.abort();
  }, [ironModalOpen, remoteService, staffRetry]);
  const preSalesOptions = (remoteService ? staff : ORG_EMPLOYEES)
    .map(e => ({ value: e.name, label: e.name + ' · ' + e.dept }));
  const afterSalesOptions = preSalesOptions;

  if (!customer) {
    if (!customerId || !remoteService) return null;
    return (
      <Drawer open title={initialCustomer?.name || '客户详情'} onClose={onClose} widthClass="max-w-6xl">
        <div role="status" aria-busy="true" className="space-y-4">
          <span className="sr-only">正在加载客户详情</span>
          <div className="oa-skeleton h-20 rounded-xl" />
          <div className="oa-skeleton h-10 rounded-xl" />
          <div className="oa-skeleton h-56 rounded-xl" />
        </div>
      </Drawer>
    );
  }

  const creditCode = getCustomerCreditCode(customer);
  const tierLabel = methodologyConfig.tierLabels?.[customer.tier] || customer.tier;
  const closeTicket = () => {
    if (dispatching) return;
    setTicket400Open(false);
    setTicket400Title('');
    setTicket400Note('');
  };
  const closeMsp = () => {
    if (dispatching) return;
    setMspDispatchOpen(false);
    setMspTitle('');
    setMspCategory('威胁处置');
    setMspSeverity('高危');
  };
  const canDispatchService = serviceReady && (ticket400Enabled || (Boolean(customer.isMspClient) && mspEnabled));

  const submitService = async (kind: '400' | 'msp') => {
    const title = (kind === '400' ? ticket400Title : mspTitle).trim();
    if (!title || dispatching || !serviceReady || !customer) return;
    setDispatching(true);
    try {
      if (kind === '400') {
        const payload = {
          customerId: customer.id, customer: customer.name, title,
          owner: customer.afterSalesOwner || user?.name || '',
          ticketSource: '400热线' as const, extra: ticket400Note.trim() || '由客户档案直接派发',
        };
        if (remoteService) {
          const result = await submit400Ticket(payload);
          pushToast(`已创建 400 工单 ${result.data.code}`, 'success');
        } else {
          create400Ticket(payload);
        }
        closeTicket();
      } else {
        const payload = {
          customerId: customer.id, customerName: customer.name, customerCode: customer.code || customer.id,
          title, category: mspCategory, severity: mspSeverity,
        };
        if (remoteService) {
          const result = await submitMspTicket({ ...payload, engineer: user?.name, idempotencyKey: mspRequestKey });
          if (result.data.status === '待派发') pushToast('已保存，等待 MSP 派发', 'info');
          else pushToast(`已派发 MSP 工单 ${result.data.mspTicketNo}`, 'success');
        } else {
          dispatchMspTicket(payload);
        }
        closeMsp();
      }
      if (remoteService) setServiceRefresh(n => n + 1);
      setMainTab('service');
    } catch (error) {
      pushToast(error instanceof Error && error.message.includes('403')
        ? '无权为该客户派发工单' : '未确认派单结果，请刷新核对', 'error');
    } finally {
      setDispatching(false);
    }
  };

  const filteredSalesProjects = relatedProjects.filter((p) =>
    salesFilter === '全部' ? true : p.projectStatus === salesFilter
  );

  const filteredRenewals = relatedRenewals.filter((r) => {
    const days = r.daysToExpiry ?? Infinity;
    if (renewPhase === '历史续约' && (r.progress || 0) < 100) return false;
    if (renewPhase === '当前商机' && ((r.progress || 0) >= 100 || days > 90)) return false;
    if (renewPhase === '未来商机' && (days <= 90 || (r.progress || 0) >= 100)) return false;
    if (renewWindow === '全部') return true;
    if (days < 0) return false;
    if (renewWindow === '30天') return days <= 30;
    if (renewWindow === '60天') return days <= 60;
    return days <= 90;
  });

  const isFollowed = Boolean(customer.followed);
  const allContacts = customer.contacts || [];
  const decisionTreeContacts = allContacts.map((ct) => {
    const rawStance = (ct.stance || ct.tendency || '').trim();
    const displayStance =
      !rawStance || rawStance === '中立者' || rawStance === '倾向中立' || rawStance === '中立'
        ? '中立'
        : rawStance;
    return {
      ...ct,
      stance: displayStance,
      tendency: displayStance,
    };
  });
  const filteredContacts = allContacts.filter((ct) =>
    contactStatusFilter === '全部' ? true : (ct.status || '在职') === contactStatusFilter
  );

  const saved = (result: { source: string; fallbackReason?: string }) => {
    if (result.source !== 'fallback') return true;
    pushToast(result.fallbackReason || '保存失败', 'warning');
    return false;
  };

  // 联系人决策树节点 CRUD（双模 API + OAStore 实时同步）
  const handleAddDecisionNode = async (payload: Omit<DecisionContactNode, 'id'>) => {
    const roleVal = (payload.decisionRole || payload.authority || '选型决策') as NonNullable<
      CustomerContactItem['decisionRole']
    >;
    const rawStance = (payload.stance || payload.tendency || '支持者').trim();
    const stanceVal = (rawStance === '中立' ? '中立者' : rawStance) as NonNullable<
      CustomerContactItem['stance']
    >;
    const statusVal = (payload.status === '离职' ? '离职' : '在职') as '在职' | '离职';
    const nextPayload: Omit<CustomerContactItem, 'id'> = {
      name: payload.name.trim(),
      gender: '男',
      dept: payload.dept?.trim() || '',
      title: payload.title?.trim() || '',
      tendency: stanceVal,
      authority: roleVal,
      decisionRole: roleVal,
      stance: stanceVal,
      phone: payload.phone?.trim() || '',
      email: payload.email?.trim() || '',
      status: statusVal,
      parentId: payload.parentId || undefined,
    };

    const res = await customerApi.upsertContactNode(customer.id, nextPayload);
    if (!saved(res)) return false;
    const savedContact = res.data;
    setRemote360((prev) =>
      prev?.customer
        ? {
            ...prev,
            customer: {
              ...prev.customer,
              contacts: [...(prev.customer.contacts || []), savedContact],
            },
          }
        : prev
    );
    if (!remoteService) addCustomerContact(customer.id, nextPayload);
    onUpdated?.();
    return true;
  };

  const handleUpdateDecisionNode = async (id: string, patch: Partial<DecisionContactNode>) => {
    const existing = allContacts.find((c) => c.id === id);
    if (!existing) return;

    const updatedItem: CustomerContactItem = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
      dept: patch.dept !== undefined ? patch.dept.trim() : existing.dept,
      title: patch.title !== undefined ? patch.title.trim() : existing.title,
      phone: patch.phone !== undefined ? patch.phone.trim() : existing.phone,
      status:
        patch.status !== undefined
          ? patch.status === '离职'
            ? '离职'
            : '在职'
          : existing.status,
      decisionRole:
        (patch.decisionRole as CustomerContactItem['decisionRole']) ?? existing.decisionRole,
      authority: patch.decisionRole || patch.authority || existing.authority,
      stance:
        patch.stance !== undefined
          ? ((patch.stance === '中立' ? '中立者' : patch.stance) as CustomerContactItem['stance'])
          : existing.stance,
      tendency:
        patch.stance !== undefined
          ? patch.stance === '中立'
            ? '中立者'
            : patch.stance
          : patch.tendency || existing.tendency,
      parentId: patch.parentId !== undefined ? patch.parentId || undefined : existing.parentId,
    };

    const result = await customerApi.upsertContactNode(customer.id, updatedItem);
    if (!saved(result)) return;
    const nextContacts = allContacts.map((c) => (c.id === id ? result.data : c));
    setRemote360((prev) =>
      prev?.customer ? { ...prev, customer: { ...prev.customer, contacts: nextContacts } } : prev
    );
    if (!remoteService) updateCustomer(customer.id, { contacts: nextContacts });
    onUpdated?.();
  };

  const handleDeleteDecisionNode = async (id: string) => {
    const target = allContacts.find((c) => c.id === id);
    if (!target) return;

    // 先将直接下级上移挂接至父节点，确保远端删除校验与树结构均不断链
    const directChildren = allContacts.filter((c) => c.parentId === id);
    for (const child of directChildren) {
      if (!saved(await customerApi.upsertContactNode(customer.id, {
        ...child,
        parentId: target.parentId || null,
      }))) return;
    }
    if (!saved(await customerApi.deleteContactNode(customer.id, id))) return;

    const nextContacts = allContacts
      .filter((c) => c.id !== id)
      .map((c) => (c.parentId === id ? { ...c, parentId: target.parentId } : c));
    setRemote360((prev) =>
      prev?.customer ? { ...prev, customer: { ...prev.customer, contacts: nextContacts } } : prev
    );
    if (!remoteService) updateCustomer(customer.id, { contacts: nextContacts });
    onUpdated?.();
  };

  const outputs = [year - 2, year - 1, year].map(y => customerPeriod(customer, String(y)).actual);
  const yoy = outputs[1] > 0 ? Number(((outputs[2] / outputs[1] - 1) * 100).toFixed(1)) : null;
  const revenueChartOption: EChartsOption | null = canUnmaskAmount && customer.performance
    ? {
        grid: { left: isMobile ? 34 : 42, right: 12, top: 24, bottom: 26 },
        tooltip: createRichAxisTooltip({
          unit: '万',
          valueFormatter: (v) => (canUnmaskAmount ? `¥${v}万` : '***'),
        }),
        xAxis: {
          type: 'category',
          data: [year - 2, year - 1, year].map(y => y + '年'),
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: OA_CHART_COLORS.ink, fontSize: isMobile ? 10.5 : 11.5, fontWeight: 600 },
        },
        yAxis: {
          type: 'value',
          splitNumber: 3,
          axisLabel: {
            fontSize: isMobile ? 10 : 11,
            color: OA_CHART_COLORS.muted,
            formatter: (v: number) => (canUnmaskAmount ? `${v}` : '***'),
          },
          splitLine: { lineStyle: { color: OA_CHART_COLORS.grid, type: 'dashed' } },
        },
        series: [
          {
            name: '年度产值',
            type: 'bar',
            barMaxWidth: isMobile ? 30 : 38,
            showBackground: true,
            backgroundStyle: { color: '#F1F5F9', borderRadius: [6, 6, 0, 0] },
            emphasis: {
              focus: 'self',
              itemStyle: { shadowBlur: 12, shadowColor: 'rgba(35,86,216,0.28)' },
            },
            blur: { itemStyle: { opacity: 0.35 } },
            data: outputs.map((val, idx) => ({
              value: val,
              itemStyle: {
                borderRadius: [6, 6, 0, 0],
                color:
                  idx === 2
                    ? vGradient(OA_CHART_COLORS.cobaltLight, OA_CHART_COLORS.cobalt)
                    : vGradient('#CBD5E1', '#94A3B8'),
              },
            })),
            label: {
              show: true,
              position: 'top',
              fontSize: isMobile ? 10.5 : 11,
              fontWeight: 600,
              color: OA_CHART_COLORS.ink,
              formatter: (p: { value?: unknown }) =>
                canUnmaskAmount ? `¥${Number(p.value ?? 0)}万` : '***',
            },
          },
        ],
      }
    : null;

  // 概览指标卡按当前开启的功能模块动态拼装，避免出现未开启模块的无效指标
  const metricItems: {
    label: string;
    value: string | number;
    unit?: string;
    dotCls: string;
    valueCls?: string;
  }[] = [];
  if (contractsEnabled) {
    metricItems.push(
      {
        label: '合同金额',
        value: canUnmaskAmount ? `¥${summary.contractAmtWan}` : '***',
        unit: canUnmaskAmount ? '万' : undefined,
        dotCls: 'bg-[#2356D8]',
        valueCls: 'text-[#1D46B8]',
      },
      {
        label: '合同数量',
        value: summary.contractCount,
        unit: '个',
        dotCls: 'bg-slate-400',
        valueCls: 'text-slate-900',
      }
    );
  }
  if (salesProjectsEnabled) {
    metricItems.push(
      {
        label: '跟进项目金额',
        value: canUnmaskAmount ? `¥${summary.activePrjWan}` : '***',
        unit: canUnmaskAmount ? '万' : undefined,
        dotCls: 'bg-[#0F8A5F]',
        valueCls: 'text-[#0F8A5F]',
      },
      {
        label: '跟进中项目',
        value: summary.activePrjCount,
        unit: '个',
        dotCls: 'bg-slate-400',
        valueCls: 'text-slate-900',
      }
    );
  }
  if (ticket400Enabled || mspEnabled) {
    metricItems.push({
      label: '服务次数 / 工时',
      value: serviceReady ? `${summary.serviceCount}次 · ${summary.serviceHours}h` : '—',
      dotCls: 'bg-[#0E7490]',
      valueCls: 'text-[#0E7490]',
    });
  }
  if (contractsEnabled && isFeatureEnabled('commerce.finance')) {
    metricItems.push({
      label: '已回款额',
      value: canUnmaskAmount ? `¥${summary.receivedAmtWan}` : '***',
      unit: canUnmaskAmount ? '万' : undefined,
      dotCls: 'bg-[#0F8A5F]',
      valueCls: 'text-slate-900',
    });
  }
  if (targetEnabled) {
    const rawPeriodTarget = customerPeriod(customer, key).target;
    const periodTarget = Number(
      (rawPeriodTarget > 0
        ? rawPeriodTarget
        : periodFilter === 'year'
        ? safeNumber(customer.annualTargetWan, 0)
        : 0
      ).toFixed(2)
    );
    metricItems.push({
      label: '周期目标',
      value: !canUnmaskAmount ? '***' : periodTarget > 0 ? `¥${periodTarget}` : '未定标',
      unit: canUnmaskAmount && periodTarget > 0 ? '万' : undefined,
      dotCls: 'bg-[#D97706]',
      valueCls: 'text-[#B45309]',
    });
  }
  if (expenseEnabled) {
    metricItems.push({
      label: '报销申请',
      value: canUnmaskAmount ? `¥${summary.expenseWan}` : '***',
      unit: canUnmaskAmount ? '万' : undefined,
      dotCls: 'bg-slate-400',
    });
  }

  const annualOutput = Number(outputs[2].toFixed(6));
  const targetAchievePct = safePercent(annualOutput, safeNumber(customer.annualTargetWan, 0));

  const industrySubtitle =
    !customer.industry2 || customer.industry2.trim() === (customer.industry1 || '').trim()
      ? customer.industry1
      : `${customer.industry1} · ${customer.industry2}`;

  const handleToggleFollow = async () => {
    if (!remoteService) return toggleCustomerFollow(customer.id);
    setFollowing(true);
    try {
      await setCustomerFollow(customer.id, !isFollowed);
      setRemote360((prev) =>
        prev?.customer
          ? { ...prev, customer: { ...prev.customer, followed: !isFollowed } }
          : prev
      );
      onUpdated?.();
    } catch {
      pushToast('关注状态保存失败', 'warning');
    } finally {
      setFollowing(false);
    }
  };

  const handleOpenServiceDispatch = () => {
    if (customer.isMspClient && mspEnabled) {
      setMspDispatchOpen(true);
    } else {
      setTicket400Title(`${customer.shortName || customer.name} 现场技术支持工单`);
      setTicket400Open(true);
    }
  };

  const handleOpenIronModal = () => {
    setIronPreSalesDraft(customer.preSalesOwner || '');
    setIronAfterSalesDraft(customer.afterSalesOwner || '');
    setIronNoteDraft(customer.ironTriangleAdmissionNote || ADMISSION_OPTIONS[0].value);
    setIronModalOpen(true);
  };

  const handleOpenSpaceModal = async () => {
    const activeContacts = (customer.contacts || []).filter((c) => c.status !== '离职');
    const first = activeContacts[0];
    setSpaceContactId(first?.id || '');
    const digits = (first?.phone || '').replace(/\D/g, '');
    setSpacePhoneTail(digits.length >= 4 ? digits.slice(-4) : '');
    setSpaceLatestGrant(null);
    setSpaceModalOpen(true);
    setSpaceLoading(true);
    try {
      const list = await listClientSpaceGrants(customer.id);
      setSpaceGrants(list);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '服务空间记录加载失败', 'warning');
    } finally {
      setSpaceLoading(false);
    }
  };

  const handleIssueSpaceGrant = async () => {
    const tail = spacePhoneTail.replace(/\D/g, '').slice(-4);
    if (!/^\d{4}$/.test(tail)) {
      pushToast('请输入 4 位联系人手机尾号', 'warning');
      return;
    }
    const picked = (customer.contacts || []).find((c) => c.id === spaceContactId);
    setSpaceIssuing(true);
    try {
      const created = await createClientSpaceGrant(
        customer.id,
        {
          contactId: picked?.id,
          contactName: picked?.name,
          contactPhoneTail: tail,
          expiresInDays: spaceExpiresDays,
        },
        customer.name
      );
      setSpaceLatestGrant(created);
      setSpaceGrants((prev) => [created, ...prev.filter((g) => g.grantId !== created.grantId)]);
      pushToast('已签发客户专属服务空间', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '签发服务空间失败', 'warning');
    } finally {
      setSpaceIssuing(false);
    }
  };

  const handleRevokeSpaceGrant = async (grantId: string) => {
    try {
      await revokeClientSpaceGrant(customer.id, grantId);
      setSpaceGrants((prev) =>
        prev.map((g) => (g.grantId === grantId ? { ...g, revoked: true } : g))
      );
      if (spaceLatestGrant?.grantId === grantId) {
        setSpaceLatestGrant((prev) => (prev ? { ...prev, revoked: true } : null));
      }
      pushToast('已吊销该服务空间访问码', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '吊销失败', 'warning');
    }
  };

  const customerCodeDisplay = customer.code || customer.id.toUpperCase();
  const healthInfo = computeCustomerHealth(customer, {
    activeRenewalUrgentCount: relatedRenewals.filter((r) => (r.daysToExpiry ?? 99) <= 30).length,
  });
  const taxBilling = extractCustomerTaxBilling(customer, creditCode);

  const handleDownloadAnnualReport = async () => {
    if (downloadingAnnualReport) return;
    setDownloadingAnnualReport(true);
    setReportDownloaded(false);
    try {
      const res = await downloadAnnualServiceReportPdf(customer.id, {
        customerName: customer.name,
        customerCode: customerCodeDisplay,
        salesOwner: customer.salesOwner,
        tier: tierLabel,
        healthScore: healthInfo.score,
        serviceCount: summary.serviceCount,
        serviceHours: summary.serviceHours,
        assetCount: relatedAssets.length,
      });
      setReportDownloaded(true);
      if (reportTimerRef.current) window.clearTimeout(reportTimerRef.current);
      reportTimerRef.current = window.setTimeout(() => setReportDownloaded(false), 2400);
      pushToast(`已生成并下载《${res.data.filename}》`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '年度服务报告生成失败', 'warning');
    } finally {
      setDownloadingAnnualReport(false);
    }
  };

  const handleCopyBillingInfo = () => {
    const lines = [
      `企业名称：${customer.name}`,
      `纳税人识别号：${taxBilling.taxNo || '待补充'}`,
      `开户银行：${taxBilling.bankName || '待补充'}`,
      `银行账号：${taxBilling.bankAccount || '待补充'}`,
      `开票电话：${taxBilling.billingPhone || '待补充'}`,
      `开票地址：${taxBilling.billingAddress || '待补充'}`,
      `收票邮箱：${taxBilling.invoiceEmail || '待补充'}`,
    ];
    copyFieldValue('billing-all', lines.join('\n'), '全部财税开票资料');
  };

  return (
    <>
      <Drawer
        open={Boolean(customer)}
        onClose={onClose}
        title={isMobile ? customer.name : `${customer.name} (${customerCodeDisplay})`}
        subtitle={
          isMobile
            ? `${customerCodeDisplay} · ${industrySubtitle ? `${industrySubtitle} · ` : ''}销售：${customer.salesOwner}`
            : `${industrySubtitle ? `${industrySubtitle} · ` : ''}销售：${customer.salesOwner}`
        }
        badge={
          <span title={tierLabel}>
            <StatusBadge value={customer.tier} />
          </span>
        }
        tone={customer.isIronTriangle && ironTriangleEnabled ? 'indigo' : 'brand'}
        widthClass="max-w-6xl"
        bodyClassName="!px-3.5 !py-3 sm:!px-6 sm:!py-3.5 [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8] [&_table]:min-w-[640px] [&_table]:w-full"
        headerExtra={
          isDesktop ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleOpenSpaceModal()}
                className="oa-btn-ghost h-7 px-2.5 text-[11px] active:scale-[0.98]"
              >
                <Globe className="h-3.5 w-3.5 text-[#2356D8]" />
                客户服务空间
              </button>
              <button
                type="button"
                disabled={downloadingAnnualReport}
                onClick={handleDownloadAnnualReport}
                className={`oa-btn-ghost h-7 px-2.5 text-[11px] active:scale-[0.98] disabled:opacity-55 ${
                  reportDownloaded ? '!border-emerald-200 !bg-emerald-50 !text-[#0F8A5F]' : ''
                }`}
              >
                {downloadingAnnualReport ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" />
                ) : reportDownloaded ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#0F8A5F]" />
                ) : (
                  <FileDown className="h-3.5 w-3.5 text-[#2356D8]" />
                )}
                {downloadingAnnualReport
                  ? '生成报告中...'
                  : reportDownloaded
                  ? '已下载报告'
                  : '年度服务报告'}
              </button>
              {canDispatchService && (
                <button
                  type="button"
                  onClick={handleOpenServiceDispatch}
                  className="oa-btn-brand h-7 px-2.5 text-[11px]"
                >
                  {customer.isMspClient && mspEnabled ? '派发 MSP 工单' : '派发工单'}
                </button>
              )}
              {ironTriangleEnabled && (
                <button
                  type="button"
                  onClick={handleOpenIronModal}
                  className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                >
                  {customer.isIronTriangle ? '铁三角团队' : '转铁三角'}
                </button>
              )}
              {erpEnabled && (
                <button
                  type="button"
                  disabled
                  title="ERP 客户核对未接通"
                  className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                >
                  ERP 未接通
                </button>
              )}
              <button
                type="button"
                disabled={following}
                aria-pressed={isFollowed}
                onClick={handleToggleFollow}
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition ${
                  isFollowed
                    ? 'border-amber-300 bg-amber-50 text-[#B45309]'
                    : 'border-[#DCE3EE] bg-white text-slate-500 hover:text-slate-900'
                }`}
              >
                <Star className={`h-3 w-3 ${isFollowed ? 'fill-amber-400 text-amber-500' : ''}`} />
                {isFollowed ? '已关注' : '关注'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={following}
              aria-pressed={isFollowed}
              onClick={handleToggleFollow}
              aria-label={isFollowed ? '取消关注' : '关注客户'}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition ${
                isFollowed
                  ? 'border-amber-300 bg-amber-50 text-[#B45309]'
                  : 'border-[#DCE3EE] bg-white text-slate-500'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isFollowed ? 'fill-amber-400 text-amber-500' : ''}`} />
              <span className="hidden sm:inline">{isFollowed ? '已关注' : '关注'}</span>
            </button>
          )
        }
      >
        <div className="space-y-3 text-xs">
          {/* 标签画像、资料完整度与紧凑端快捷操作行 */}
          <div className="space-y-2.5 rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:px-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {customer.industryPosition && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-emerald-200/80">
                    {customer.industryPosition}
                  </span>
                )}
                {customer.isIronTriangle && ironTriangleEnabled && (
                  <IronTriangleBadge label="KA 铁三角" />
                )}
                {customer.isMspClient && mspEnabled && (
                  <MspBadge tenantCode={customer.mspTenantCode} />
                )}
                {(!isRemoteApiMode() || remote360?.customer?.listingKnown) && (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                    {customer.listingKnown
                      ? customer.isListed === '是'
                        ? '上市企业'
                        : '非上市'
                      : '上市情况未知'}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${
                    healthInfo.tone === 'emerald'
                      ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                      : healthInfo.tone === 'amber'
                      ? 'bg-amber-50 text-[#B45309] ring-amber-200'
                      : 'bg-rose-50 text-[#DC2626] ring-rose-200'
                  }`}
                >
                  <HeartPulse className="h-3 w-3" />
                  健康度 {healthInfo.score} · {healthInfo.level}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                    (customer.unfollowedDays || 0) > 15
                      ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                      : 'bg-white text-slate-500 ring-1 ring-[#E2E8F0]'
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  {!customer.lastVisitAt || customer.lastVisitAt === '待跟进'
                    ? '待跟进'
                    : `未跟进 ${customer.unfollowedDays} 天`}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-400">资料完整度</span>
                <ProgressBar
                  value={customer.profileCompleteness ?? 0}
                  tone="emerald"
                  widthClass="w-20 sm:w-24"
                />
              </div>
            </div>

            {/* 手机与平板竖屏（<1024px）快捷动作条：避免挤占抽屉顶栏标题空间 */}
            {!isDesktop && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[#EDF2F7] pt-2.5">
                <button
                  type="button"
                  onClick={() => void handleOpenSpaceModal()}
                  className="oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98]"
                >
                  <Globe className="h-3.5 w-3.5 text-[#2356D8]" />
                  客户服务空间
                </button>
                <button
                  type="button"
                  disabled={downloadingAnnualReport}
                  onClick={handleDownloadAnnualReport}
                  className={`oa-btn-ghost h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-55 ${
                    reportDownloaded ? '!border-emerald-200 !bg-emerald-50 !text-[#0F8A5F]' : ''
                  }`}
                >
                  {downloadingAnnualReport ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" />
                  ) : reportDownloaded ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#0F8A5F]" />
                  ) : (
                    <FileDown className="h-3.5 w-3.5 text-[#2356D8]" />
                  )}
                  {downloadingAnnualReport
                    ? '生成报告中...'
                    : reportDownloaded
                    ? '已下载报告'
                    : '年度服务报告'}
                </button>
                {canDispatchService && (
                  <button
                    type="button"
                    onClick={handleOpenServiceDispatch}
                    className="oa-btn-brand h-8 px-3 text-xs"
                  >
                    {customer.isMspClient && mspEnabled ? '派发 MSP 工单' : '派发工单'}
                  </button>
                )}
                {ironTriangleEnabled && (
                  <button
                    type="button"
                    onClick={handleOpenIronModal}
                    className="oa-btn-ghost h-8 px-3 text-xs"
                  >
                    {customer.isIronTriangle ? '铁三角团队' : '转铁三角'}
                  </button>
                )}
                {erpEnabled && (
                  <button
                    type="button"
                    disabled
                    title="ERP 客户核对未接通"
                    className="oa-btn-ghost h-8 px-2.5 text-xs"
                  >
                    ERP 未接通
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 可收起经营概览面板（默认收起，保证首屏空间优先展示业务页签与决策链关系图） */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white px-3.5 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:px-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-slate-900">
                  <Activity className="h-3.5 w-3.5 text-[#2356D8]" />
                  经营概览
                </span>
                {!showMetrics && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-slate-500">
                    {contractsEnabled && (
                      <span>
                        合同{' '}
                        <strong className="font-semibold text-[#2356D8]">
                          {canUnmaskAmount ? `¥${summary.contractAmtWan}万` : '***'}
                        </strong>
                      </span>
                    )}
                    {salesProjectsEnabled && (
                      <span>
                        在跟{' '}
                        <strong className="font-semibold text-[#0F8A5F]">
                          {summary.activePrjCount} 个
                        </strong>
                      </span>
                    )}
                    {targetEnabled && (
                      <span className="hidden sm:inline">
                        年目标{' '}
                        <strong className="font-semibold text-slate-800">
                          {customer.annualTargetWan
                            ? canUnmaskAmount
                              ? `¥${customer.annualTargetWan}万`
                              : '***'
                            : '未定标'}
                        </strong>
                      </span>
                    )}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {showMetrics && (
                  <Select
                    size="small"
                    aria-label="统计周期"
                    value={periodFilter}
                    onChange={(v) => setPeriodFilter(v)}
                    className="w-24 sm:w-28"
                    options={[
                      { value: 'year', label: `${year} 全年` },
                      { value: 'quarter', label: periodKey(month, 'quarter') },
                      { value: 'month', label: month },
                    ]}
                  />
                )}
                <button
                  type="button"
                  aria-expanded={showMetrics}
                  onClick={() => setShowMetrics((v) => !v)}
                  className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[#2356D8] transition hover:bg-[#EEF3FF]"
                >
                  <span>{showMetrics ? '收起' : '展开'}</span>
                  {showMetrics ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <AnimatePresence initial={false}>
              {showMetrics && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="mt-2.5 overflow-hidden border-t border-[#EDF2F7]">
                    <div className="-ml-px -mt-px grid grid-cols-2 sm:grid-cols-4">
                      {metricItems.map((item) => (
                        <div
                          key={item.label}
                          className="min-w-0 border-l border-t border-[#EDF2F7] px-3 py-2.5 sm:px-3.5"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.dotCls}`}
                              aria-hidden="true"
                            />
                            <span className="truncate">{item.label}</span>
                          </div>
                          <div className="mt-1.5 flex items-baseline gap-1">
                            <span
                              className={`inline-flex items-baseline truncate text-[15px] font-semibold leading-none tracking-[-0.02em] tabular-nums sm:text-[17px] ${
                                item.valueCls || 'text-slate-900'
                              }`}
                            >
                              <FormattedMetricValue value={item.value} />
                            </span>
                            {item.unit && (
                              <span className="shrink-0 text-[11px] font-medium text-slate-400">
                                {item.unit}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 主体双栏：左 9 业务页签（按套餐裁剪）+ 右侧动态时间轴 */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="min-w-0 space-y-3 lg:col-span-9">
              {/* 一级页签导航（9 签单行丝滑横滑 + 居中聚焦 + 实心钴蓝主层级） */}
              <div className="relative overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div role="group" aria-label="客户详情栏目" onKeyDown={moveTabFocus} className="flex flex-nowrap items-center gap-0.5 overflow-x-auto p-1 pr-7 no-scrollbar scroll-smooth md:gap-0 md:pr-1 xl:gap-0.5">
                  {availableTabs.map((t) => {
                    const active = mainTab === t.key;
                    return (
                      <button
                        key={t.key}
                        ref={(el) => {
                          mainTabRefs.current[t.key] = el;
                        }}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMainTab(t.key)}
                        className={`relative inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap transition md:min-h-[30px] md:gap-0.5 md:px-[6px] md:text-[11.5px] xl:gap-1 xl:px-2 xl:text-xs ${
                          active
                            ? 'font-semibold text-white'
                            : 'text-slate-600 hover:bg-[#F3F6FA] hover:text-slate-900'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="cus360-main-tab-pill"
                            transition={{ type: 'spring', stiffness: 520, damping: 38 }}
                            className="absolute inset-0 rounded-lg bg-[#2356D8] shadow-[0_1px_2px_rgba(35,86,216,0.28)]"
                          />
                        )}
                        <span className="relative z-10">{t.label}</span>
                        {t.count !== undefined && (
                          <span
                            className={`relative z-10 rounded-full px-1.5 py-[1px] text-[10px] leading-tight tabular-nums ${
                              active ? 'bg-white/20 text-white' : 'bg-slate-200/75 text-slate-500'
                            }`}
                          >
                            {t.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                <div
                  className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-white via-white/85 to-transparent md:hidden"
                  aria-hidden="true"
                />
              </div>

              <motion.div
                key={mainTab}
                initial={{ opacity: 0.6, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                className="min-w-0 space-y-3"
              >
              {/* TAB 1: 主信息 */}
              {mainTab === 'main' && (
                <div className="space-y-3">
                  <div className="relative">
                    <div role="group" aria-label="客户主信息" onKeyDown={moveTabFocus} className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 pr-6 no-scrollbar scroll-smooth md:pr-0">
                      {availableMainSubTabs.map((s) => (
                        <button
                          key={s.key}
                          ref={(el) => {
                            subTabRefs.current[s.key] = el;
                          }}
                          type="button"
                          aria-pressed={mainSubTab === s.key}
                          onClick={() => {
                            setMainSubTab(s.key);
                            if (s.key === 'contacts') setShowMetrics(false);
                          }}
                          className={`min-h-[32px] shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] font-medium transition sm:min-h-0 sm:text-[11px] ${
                            mainSubTab === s.key
                              ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                              : 'bg-slate-100/80 text-slate-600 hover:bg-[#F3F6FA] hover:text-slate-900'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                    <div
                      className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[#F7F9FC] via-[#F7F9FC]/80 to-transparent md:hidden"
                      aria-hidden="true"
                    />
                  </div>

                  <motion.div
                    key={mainSubTab}
                    initial={{ opacity: 0.72, y: 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                  >
                  {mainSubTab === 'info' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:grid-cols-3 sm:gap-3 sm:p-4">
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            客户等级<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-semibold text-slate-800 sm:mt-0 sm:inline">
                            {tierLabel}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            客户来源<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-medium text-slate-800 sm:mt-0 sm:inline">
                            {customer.source || '—'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            采购偏好<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-medium text-slate-800 sm:mt-0 sm:inline">
                            {customer.purchasePreference?.join(' / ') || '—'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            客情关系<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-medium text-[#1D46B8] sm:mt-0 sm:inline">
                            {customer.relationshipLevel || '—'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            活跃周期<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-medium text-slate-800 sm:mt-0 sm:inline">
                            {customer.lifecycleStatus || '—'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            回款习惯<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-medium text-[#0F8A5F] sm:mt-0 sm:inline">
                            {customer.paymentHabit || '—'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            企业规模<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-medium text-slate-800 sm:mt-0 sm:inline">
                            {customer.scale || '—'}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            销售负责人<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-semibold text-slate-900 sm:mt-0 sm:inline">
                            {customer.salesOwner}
                          </div>
                        </div>
                        <div className="col-span-2 min-w-0 sm:col-span-1">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            售前 / 售后<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 truncate font-semibold text-slate-900 sm:mt-0 sm:inline">
                            {customer.preSalesOwner || '—'} / {customer.afterSalesOwner || '—'}
                          </div>
                        </div>
                        <div className="col-span-2 min-w-0 sm:col-span-3">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            统一社会信用代码<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 break-all font-mono text-slate-700 sm:mt-0 sm:inline">
                            {maskCreditCode(creditCode, true)}
                          </div>
                        </div>
                        <div className="col-span-2 min-w-0 sm:col-span-3">
                          <div className="text-[11px] text-slate-400 sm:inline">
                            办公地址<span className="hidden sm:inline">：</span>
                          </div>
                          <div className="mt-0.5 break-words text-slate-700 sm:mt-0 sm:inline">
                            {customer.address || '—'}
                          </div>
                        </div>
                      </div>

                      {/* 客户健康度评分（0~100）与财税开票资料双卡 */}
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4 md:col-span-5">
                          <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2.5">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                              <HeartPulse className="h-3.5 w-3.5 text-[#2356D8]" />
                              客户健康度
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                                healthInfo.tone === 'emerald'
                                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                                  : healthInfo.tone === 'amber'
                                  ? 'bg-amber-50 text-[#B45309] ring-amber-200'
                                  : 'bg-rose-50 text-[#DC2626] ring-rose-200'
                              }`}
                            >
                              {healthInfo.level}
                            </span>
                          </div>
                          <div className="mt-3 flex items-center gap-3.5">
                            <RingGauge
                              value={healthInfo.score}
                              size={62}
                              strokeWidth={6}
                              color={
                                healthInfo.tone === 'emerald'
                                  ? '#0F8A5F'
                                  : healthInfo.tone === 'amber'
                                  ? '#D97706'
                                  : '#DC2626'
                              }
                              subLabel="综合分"
                            />
                            <div className="min-w-0 flex-1 space-y-2">
                              {healthInfo.factors.map((f) => {
                                const pct = Math.round((f.score / f.max) * 100);
                                return (
                                  <div key={f.label} className="space-y-1">
                                    <div className="flex items-center justify-between gap-2 text-[11px]">
                                      <span className="truncate font-medium text-slate-700">{f.label}</span>
                                      <span className="shrink-0 tabular-nums text-slate-500">
                                        {f.note} · <strong className="text-slate-800">{f.score}/{f.max}</strong>
                                      </span>
                                    </div>
                                    <div className="h-1.5 overflow-hidden rounded-full bg-[#EDF2F7]">
                                      <motion.div
                                        initial={{ width: 0 }}
                                        animate={{ width: `${pct}%` }}
                                        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                                        className={`h-full rounded-full ${
                                          pct >= 80
                                            ? 'bg-[#0F8A5F]'
                                            : pct >= 55
                                            ? 'bg-[#2356D8]'
                                            : 'bg-[#D97706]'
                                        }`}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4 md:col-span-7">
                          <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2.5">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                              <ReceiptText className="h-3.5 w-3.5 text-[#2356D8]" />
                              财税开票资料
                            </span>
                            <button
                              type="button"
                              onClick={handleCopyBillingInfo}
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition active:scale-[0.97] ${
                                copiedKey === 'billing-all'
                                  ? 'bg-emerald-50 text-[#0F8A5F]'
                                  : 'text-[#2356D8] hover:bg-[#EEF3FF]'
                              }`}
                            >
                              {copiedKey === 'billing-all' ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  已复制全部
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  一键复制
                                </>
                              )}
                            </button>
                          </div>
                          <div className="mt-2.5 grid grid-cols-1 gap-x-4 gap-y-2.5 text-xs sm:grid-cols-2">
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-400">纳税人识别号</div>
                              <div className="mt-0.5 flex items-center gap-1.5">
                                <span className="min-w-0 break-all font-mono font-medium text-slate-800 tabular-nums">
                                  {taxBilling.taxNo || '待补充'}
                                </span>
                                {taxBilling.taxNo && (
                                  <button
                                    type="button"
                                    onClick={() => copyFieldValue('taxNo', taxBilling.taxNo, '纳税人识别号')}
                                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                                    aria-label="复制纳税人识别号"
                                    title="复制税号"
                                  >
                                    {copiedKey === 'taxNo' ? (
                                      <Check className="h-3 w-3 text-[#0F8A5F]" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-400">开户银行</div>
                              <div className="mt-0.5 flex items-center gap-1.5">
                                <span className="min-w-0 truncate font-medium text-slate-800" title={taxBilling.bankName}>
                                  {taxBilling.bankName || '待补充'}
                                </span>
                                {taxBilling.bankName && (
                                  <button
                                    type="button"
                                    onClick={() => copyFieldValue('bankName', taxBilling.bankName, '开户银行')}
                                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                                    aria-label="复制开户银行"
                                    title="复制开户行"
                                  >
                                    {copiedKey === 'bankName' ? (
                                      <Check className="h-3 w-3 text-[#0F8A5F]" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-400">银行账号</div>
                              <div className="mt-0.5 flex items-center gap-1.5">
                                <span className="min-w-0 break-all font-mono font-medium text-slate-800 tabular-nums">
                                  {taxBilling.bankAccount || '待补充'}
                                </span>
                                {taxBilling.bankAccount && (
                                  <button
                                    type="button"
                                    onClick={() => copyFieldValue('bankAccount', taxBilling.bankAccount, '银行账号')}
                                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 transition hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                                    aria-label="复制银行账号"
                                    title="复制账号"
                                  >
                                    {copiedKey === 'bankAccount' ? (
                                      <Check className="h-3 w-3 text-[#0F8A5F]" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-400">开票电话</div>
                              <div className="mt-0.5 font-mono font-medium text-slate-800 tabular-nums">
                                {taxBilling.billingPhone || '待补充'}
                              </div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-400">收票邮箱</div>
                              <div className="mt-0.5 truncate font-mono text-slate-700" title={taxBilling.invoiceEmail}>
                                {taxBilling.invoiceEmail || '待补充'}
                              </div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] text-slate-400">开票地址</div>
                              <div className="mt-0.5 truncate text-slate-700" title={taxBilling.billingAddress}>
                                {taxBilling.billingAddress || '待补充'}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      {customer.isIronTriangle && ironTriangleEnabled && (
                        <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">铁三角协同</span>
                            <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                              {customer.ironTriangleAdmissionNote || '—'}
                            </span>
                          </div>
                          <div className="mt-3 grid grid-cols-2 gap-y-3 border-t border-[#EDF2F7] pt-3 sm:grid-cols-4 sm:gap-y-0 sm:divide-x sm:divide-[#EDF2F7]">
                            <div className="pr-3">
                              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" aria-hidden="true" />
                                重点项目
                              </div>
                              <div className="mt-1.5 flex items-baseline gap-1">
                                <span className="text-[17px] font-semibold leading-none tabular-nums text-[#1D46B8]">
                                  <FormattedMetricValue
                                    value={relatedProjects.filter((p) => p.operationMode === 'ironTriangle').length}
                                  />
                                </span>
                                <span className="text-[11px] font-medium text-slate-400">个</span>
                              </div>
                            </div>
                            <div className="pl-3 sm:px-3">
                              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" aria-hidden="true" />
                                内部教练
                              </div>
                              <div className="mt-1.5 flex items-baseline gap-1">
                                <span className="text-[17px] font-semibold leading-none tabular-nums text-[#0F8A5F]">
                                  <FormattedMetricValue
                                    value={allContacts.filter((ct) => ct.stance === '教练' || ct.tendency === '教练').length}
                                  />
                                </span>
                                <span className="text-[11px] font-medium text-slate-400">位</span>
                              </div>
                            </div>
                            <div className="pr-3 sm:px-3">
                              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                                在建交付
                              </div>
                              <div className="mt-1.5 flex items-baseline gap-1">
                                {deliveryEnabled ? (
                                  <>
                                    <span className="text-[17px] font-semibold leading-none tabular-nums text-slate-900">
                                      <FormattedMetricValue
                                        value={relatedDeliveries.filter((d) => d.status !== '完成').length}
                                      />
                                    </span>
                                    <span className="text-[11px] font-medium text-slate-400">项</span>
                                  </>
                                ) : (
                                  <span className="text-[17px] font-semibold leading-none text-slate-400">—</span>
                                )}
                              </div>
                            </div>
                            <div className="pl-3">
                              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-[#D97706]" aria-hidden="true" />
                                待续保
                              </div>
                              <div className="mt-1.5 flex items-baseline gap-1">
                                {renewalEnabled ? (
                                  <>
                                    <span className="text-[17px] font-semibold leading-none tabular-nums text-[#B45309]">
                                      <FormattedMetricValue value={relatedRenewals.length} />
                                    </span>
                                    <span className="text-[11px] font-medium text-slate-400">项</span>
                                  </>
                                ) : (
                                  <span className="text-[17px] font-semibold leading-none text-slate-400">—</span>
                                )}
                              </div>
                            </div>
                          </div>
                          {salesProjectsEnabled &&
                            relatedProjects.some((p) => p.operationMode === 'ironTriangle') && (
                              <div className="mt-3 border-t border-[#EDF2F7] pt-3">
                                <div className="mb-1.5 text-[11px] font-medium text-slate-500">
                                  重点项目
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {relatedProjects
                                    .filter((p) => p.operationMode === 'ironTriangle')
                                    .map((p) => (
                                      <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => handleOpenProject(p.id)}
                                        className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-2.5 py-1 text-[11px] font-medium text-slate-800 transition hover:border-[#2356D8] hover:bg-white hover:text-[#2356D8]"
                                      >
                                        <span className="shrink-0 font-mono text-[10px] font-bold text-[#3730A3]">
                                          {p.ironTriangleCode || p.code}
                                        </span>
                                        <span className="max-w-[380px] truncate sm:max-w-[460px]">{p.name}</span>
                                        <StatusBadge value={p.stage} />
                                      </button>
                                    ))}
                                </div>
                              </div>
                            )}
                        </div>
                      )}

                      {revenueChartOption && (
                        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                          <div className="mb-2 flex items-center justify-between">
                            <span className="font-semibold text-slate-900">
                              近 3 年产值走势（万元）
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${
                                yoy !== null && yoy >= 0
                                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                                  : 'bg-rose-50 text-[#DC2626] ring-rose-200/80'
                              }`}
                            >
                              {yoy === null ? '暂无同比' : `同比 ${yoy >= 0 ? '+' : ''}${yoy}%`}
                            </span>
                          </div>
                          <EChart option={revenueChartOption} height={isMobile ? 168 : 156} dotGrid />
                        </div>
                      )}
                    </div>
                  )}

                  {mainSubTab === 'contacts' && (
                    <div className="space-y-3">
                      {/* 决策链关系图置顶：确保 1440×900 首屏内根节点、子节点与连线完整可见 */}
                      <div className="[&_div:not(.ring-2):has(>span.bg-slate-400)]:border-[#DCE3EE]">
                        <DecisionTreeOrgChart
                          contacts={decisionTreeContacts}
                          canUnmaskPhone={canUnmaskPhone}
                          onAddNode={async payload => { await handleAddDecisionNode(payload); }}
                          onUpdateNode={handleUpdateDecisionNode}
                          onDeleteNode={handleDeleteDecisionNode}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="inline-flex items-center gap-0.5 rounded-lg bg-[#F1F5F9] p-0.5">
                          {(['全部', '在职', '离职'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              aria-pressed={contactStatusFilter === st}
                              onClick={() => setContactStatusFilter(st)}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-medium tabular-nums transition ${
                                contactStatusFilter === st
                                  ? 'bg-white font-semibold text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-inset ring-[#DCE3EE]'
                                  : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              {st} (
                              {
                                allContacts.filter(
                                  (c) => st === '全部' || (c.status || '在职') === st
                                ).length
                              }
                              )
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          aria-expanded={addContactOpen}
                          onClick={() => setAddContactOpen((v) => !v)}
                          className="oa-btn-brand h-7 px-2.5 text-[11px]"
                        >
                          {addContactOpen ? '收起表单' : '+ 添加联系人'}
                        </button>
                      </div>

                      {addContactOpen && (
                        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#C7D8FE] bg-[#F8FAFF] p-3 sm:grid-cols-6">
                          <Input
                            aria-label="联系人姓名"
                            size="small"
                            autoFocus
                            value={ctName}
                            onChange={(e) => setCtName(e.target.value)}
                            placeholder="姓名 *"
                          />
                          <Input
                            aria-label="部门"
                            size="small"
                            value={ctDept}
                            onChange={(e) => setCtDept(e.target.value)}
                            placeholder="部门"
                          />
                          <Input
                            aria-label="职务"
                            size="small"
                            value={ctTitle}
                            onChange={(e) => setCtTitle(e.target.value)}
                            placeholder="职务"
                          />
                          <Select
                            aria-label="决策角色"
                            size="small"
                            value={ctRole}
                            onChange={(v) => setCtRole(v)}
                            options={ROLE_OPTIONS}
                          />
                          <Select
                            aria-label="立场"
                            size="small"
                            value={ctStance}
                            onChange={(v) => setCtStance(v)}
                            options={STANCE_OPTIONS}
                          />
                          <Input
                            aria-label="手机号"
                            size="small"
                            inputMode="tel"
                            value={ctPhone}
                            onChange={(e) => setCtPhone(e.target.value)}
                            placeholder="手机号"
                          />
                          <Select
                            aria-label="汇报上级"
                            size="small"
                            allowClear
                            showSearch
                            optionFilterProp="label"
                            value={ctParentId || undefined}
                            onChange={(v) => setCtParentId(v || '')}
                            placeholder="选择汇报上级（可选）"
                            className="sm:col-span-4"
                            options={allContacts.map((p) => ({
                              value: p.id,
                              label: `汇报上级：${p.name}（${p.title}）`,
                            }))}
                          />
                          <button
                            type="button"
                            disabled={Boolean(savingAction)}
                            onClick={() => void saveAction('contact', async () => {
                              if (!ctName.trim()) {
                                pushToast('请输入联系人姓名', 'warning');
                                return;
                              }
                              const added = await handleAddDecisionNode({
                                name: ctName.trim(),
                                dept: ctDept.trim(),
                                title: ctTitle.trim(),
                                decisionRole: ctRole,
                                authority: ctRole,
                                stance: ctStance,
                                tendency: ctStance,
                                phone: ctPhone.trim(),
                                status: '在职',
                                parentId: ctParentId || undefined,
                              });
                              if (!added) return;
                              setCtName('');
                              setCtDept('');
                          setCtTitle('');
                          setCtRole('选型决策');
                          setCtStance('支持者');
                          setContactStatusFilter('全部');
                              setCtPhone('');
                              setCtParentId('');
                              setAddContactOpen(false);
                            })}
                            className="oa-btn-brand h-9 justify-center sm:col-span-2 sm:h-[30px]"
                          >
                            {savingAction === 'contact' ? '保存中…' : '保存至决策树'}
                          </button>
                        </div>
                      )}

                      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                        {/* 手机端联系人卡片流 */}
                        <div className="divide-y divide-[#EDF2F7] md:hidden">
                          {filteredContacts.length === 0 ? (
                            <div className="px-4 py-8 text-center text-slate-400">
                              暂无符合条件的联系人
                            </div>
                          ) : (
                            filteredContacts.map((ct) => (
                              <div key={ct.id} className="space-y-2 px-3.5 py-3">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="truncate text-[13px] font-semibold text-slate-900">
                                        {ct.name}
                                      </span>
                                      <StatusBadge value={ct.status || '在职'} />
                                    </div>
                                    <div className="mt-0.5 truncate text-[11px] text-slate-500">
                                      {[ct.dept, ct.title].filter(Boolean).join(' · ') || '—'}
                                    </div>
                                  </div>
                                  <Popconfirm
                                    title={`删除联系人「${ct.name}」？`}
                                    okText="删除"
                                    cancelText="取消"
                                    okButtonProps={{ danger: true }}
                                    onConfirm={() => handleDeleteDecisionNode(ct.id)}
                                  >
                                    <button
                                      type="button"
                                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                                      aria-label={`删除联系人 ${ct.name}`}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </Popconfirm>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2 text-[11px]">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-medium text-slate-700">
                                      {ct.decisionRole || ct.authority || '—'}
                                    </span>
                                    <span
                                      className={`inline-flex rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                                        ct.stance === '教练'
                                          ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                                          : ct.stance === '支持者'
                                          ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                                          : ct.stance === '反对者'
                                          ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                                          : 'bg-slate-100 text-slate-600 ring-slate-200'
                                      }`}
                                    >
                                      {!ct.stance || ct.stance === '中立者'
                                        ? '中立'
                                        : ct.stance || ct.tendency}
                                    </span>
                                  </div>
                                  <span className="font-mono text-[11px] tabular-nums text-slate-600">
                                    {maskPhone(ct.phone, canUnmaskPhone)}
                                  </span>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        {/* 平板/桌面联系人表格 */}
                        <div className="hidden overflow-x-auto md:block">
                          <table className="oa-table text-xs">
                            <thead>
                              <tr>
                                <th className="px-4 py-2.5">姓名与职务</th>
                                <th className="px-3 py-2.5">部门</th>
                                <th className="px-3 py-2.5">决策角色</th>
                                <th className="px-3 py-2.5">立场倾向</th>
                                <th className="px-3 py-2.5">电话</th>
                                <th className="px-3 py-2.5">状态</th>
                                <th className="px-3 py-2.5 text-right">操作</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredContacts.length === 0 ? (
                                <tr>
                                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                                    暂无符合条件的联系人
                                  </td>
                                </tr>
                              ) : (
                                filteredContacts.map((ct) => (
                                  <tr key={ct.id} className="oa-row">
                                    <td className="px-4 py-2.5">
                                      <div className="font-semibold text-slate-900">{ct.name}</div>
                                      <div className="text-[11px] text-slate-400">{ct.title}</div>
                                    </td>
                                    <td className="px-3 py-2.5 text-slate-600">{ct.dept}</td>
                                    <td className="px-3 py-2.5 font-medium text-slate-800">
                                      {ct.decisionRole || ct.authority}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <span
                                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
                                          ct.stance === '教练'
                                            ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200'
                                            : ct.stance === '支持者'
                                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]'
                                            : ct.stance === '反对者'
                                            ? 'bg-rose-50 text-[#DC2626] ring-rose-200'
                                            : 'bg-slate-100 text-slate-600 ring-slate-200'
                                        }`}
                                      >
                                        {!ct.stance || ct.stance === '中立者'
                                          ? '中立'
                                          : ct.stance || ct.tendency}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                                      {maskPhone(ct.phone, canUnmaskPhone)}
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <StatusBadge value={ct.status || '在职'} />
                                    </td>
                                    <td className="px-3 py-2.5 text-right">
                                      <Popconfirm
                                        title={`删除联系人「${ct.name}」？`}
                                        okText="删除"
                                        cancelText="取消"
                                        okButtonProps={{ danger: true }}
                                        onConfirm={() => handleDeleteDecisionNode(ct.id)}
                                      >
                                        <button
                                          type="button"
                                          className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 transition hover:bg-rose-50 hover:text-[#DC2626]"
                                          aria-label={`删除联系人 ${ct.name}`}
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      </Popconfirm>
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}

                  {mainSubTab === 'target' && targetEnabled && (
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-3.5 sm:p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                          <Target className="h-4 w-4 text-[#2356D8]" />
                          <span>{year} 年度产值目标</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTargetDraft(customer.annualTargetWan || null);
                            setTargetEditOpen(true);
                          }}
                          className="oa-btn-brand h-8 px-3 text-xs sm:h-7 sm:px-2.5 sm:text-[11px]"
                        >
                          调整目标
                        </button>
                      </div>
                      <div className="mt-3.5 grid grid-cols-2 gap-y-3 border-t border-[#EDF2F7] pt-3.5 sm:mt-4 sm:grid-cols-3 sm:gap-y-0 sm:divide-x sm:divide-[#EDF2F7]">
                        <div className="min-w-0 pr-3 sm:pr-4">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden="true" />
                            年度产值目标
                          </div>
                          <div className="mt-1.5 flex items-baseline gap-1">
                            <span className="inline-flex items-baseline text-[17px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-slate-900 sm:text-[19px]">
                              <FormattedMetricValue
                                value={canUnmaskAmount ? `¥${customer.annualTargetWan || 0}` : '***'}
                              />
                            </span>
                            {canUnmaskAmount && (
                              <span className="text-[11px] font-medium text-slate-400">万</span>
                            )}
                          </div>
                        </div>
                        <div className="min-w-0 pl-3 sm:px-4">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#2356D8]" aria-hidden="true" />
                            当年已签约产值
                          </div>
                          <div className="mt-1.5 flex items-baseline gap-1">
                            <span className="inline-flex items-baseline text-[17px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[#1D46B8] sm:text-[19px]">
                              <FormattedMetricValue
                                value={canUnmaskAmount ? `¥${Number(annualOutput.toFixed(2))}` : '***'}
                              />
                            </span>
                            {canUnmaskAmount && (
                              <span className="text-[11px] font-medium text-slate-400">万</span>
                            )}
                          </div>
                        </div>
                        <div className="col-span-2 min-w-0 border-t border-[#EDF2F7] pt-3 sm:col-span-1 sm:border-t-0 sm:pl-4 sm:pt-0">
                          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#0F8A5F]" aria-hidden="true" />
                            目标完成率
                          </div>
                          <div className="mt-1.5 flex items-baseline">
                            <span className="inline-flex items-baseline text-[17px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-[#0F8A5F] sm:text-[19px]">
                              <FormattedMetricValue
                                value={
                                  !canUnmaskAmount
                                    ? '***'
                                    : customer.annualTargetWan
                                    ? `${targetAchievePct}%`
                                    : '未定标'
                                }
                              />
                            </span>
                          </div>
                        </div>
                      </div>
                      {customer.workPlanSummary && (
                        <div className="mt-3 rounded-lg bg-[#EEF3FF]/60 px-3 py-2 text-slate-700">
                          <strong>年度攻坚计划：</strong>
                          {customer.workPlanSummary}
                        </div>
                      )}
                    </div>
                  )}

                  {mainSubTab === 'expense' && expenseEnabled && (
                    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                      {/* 手机端费用报销卡流 */}
                      <div className="divide-y divide-[#EDF2F7] md:hidden">
                        {relatedExpenses.length === 0 ? (
                          <div className="px-4 py-8 text-center text-slate-400">
                            暂无费用报销记录
                          </div>
                        ) : (
                          relatedExpenses.map((ex) => (
                            <div key={ex.id} className="space-y-1.5 px-3.5 py-3">
                              <div className="flex items-start justify-between gap-2">
                                <span className="min-w-0 flex-1 font-semibold text-slate-900">
                                  {String(ex.title || ex.type || '—')}
                                </span>
                                <StatusBadge value={String(ex.status || '—')} />
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px]">
                                <span className="truncate font-mono text-[#1D46B8]">
                                  {String(ex.code || ex.id)} ·{' '}
                                  <span className="font-sans text-slate-500">
                                    {String(ex.owner || customer.salesOwner)}
                                  </span>
                                </span>
                                <span className="shrink-0 font-bold tabular-nums text-slate-900">
                                  {maskAmount(safeNumber(ex.amount, 0), canUnmaskAmount)}
                                </span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="hidden overflow-x-auto md:block">
                        <table className="oa-table text-xs">
                          <thead>
                            <tr>
                              <th className="px-4 py-2.5">报销单号</th>
                              <th className="px-3 py-2.5">事由 / 费用类型</th>
                              <th className="px-3 py-2.5">报销人</th>
                              <th className="px-3 py-2.5 text-right">金额</th>
                              <th className="px-4 py-2.5 text-right">状态</th>
                            </tr>
                          </thead>
                          <tbody>
                            {relatedExpenses.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                                  暂无费用报销记录
                                </td>
                              </tr>
                            ) : (
                              relatedExpenses.map((ex) => (
                                <tr key={ex.id} className="oa-row">
                                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#1D46B8]">
                                    {String(ex.code || ex.id)}
                                  </td>
                                  <td className="px-3 py-2.5 font-medium text-slate-800">
                                    {String(ex.title || ex.type || '—')}
                                  </td>
                                  <td className="px-3 py-2.5 text-slate-600">
                                    {String(ex.owner || customer.salesOwner)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                                    {maskAmount(safeNumber(ex.amount, 0), canUnmaskAmount)}
                                  </td>
                                  <td className="px-4 py-2.5 text-right">
                                    <StatusBadge value={String(ex.status || '—')} />
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  </motion.div>
                </div>
              )}

              {/* TAB 2: 项目信息 */}
              {mainTab === 'projects' && salesProjectsEnabled && (
                <div className="space-y-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-pressed={projectTrack === 'sales'}
                        onClick={() => setProjectTrack('sales')}
                        className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition sm:min-h-0 ${
                          projectTrack === 'sales'
                            ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                            : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/80'
                        }`}
                      >
                        销售项目 ({relatedProjects.length})
                      </button>
                      {renewalEnabled && (
                        <button
                          type="button"
                          aria-pressed={projectTrack === 'renewal'}
                          onClick={() => setProjectTrack('renewal')}
                          className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition sm:min-h-0 ${
                            projectTrack === 'renewal'
                              ? 'bg-emerald-50 text-[#0F8A5F] ring-1 ring-inset ring-emerald-200'
                              : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/80'
                          }`}
                        >
                          续费维保 ({relatedRenewals.length})
                        </button>
                      )}
                    </div>

                    {projectTrack === 'sales' ? (
                      <div className="inline-flex flex-nowrap items-center gap-0.5 overflow-x-auto rounded-lg bg-[#F1F5F9] p-0.5 no-scrollbar">
                        {(['全部', '跟单中', '签约', '丢单'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            aria-pressed={salesFilter === st}
                            onClick={() => setSalesFilter(st)}
                            className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                              salesFilter === st
                                ? 'bg-white font-semibold text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.06)] ring-1 ring-inset ring-[#DCE3EE]'
                                : 'text-slate-500 hover:text-slate-800'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar sm:flex-wrap">
                        {(['全部', '当前商机', '历史续约', '未来商机'] as const).map((ph) => (
                          <button
                            key={ph}
                            type="button"
                            aria-pressed={renewPhase === ph}
                            onClick={() => setRenewPhase(ph)}
                            className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ${
                              renewPhase === ph
                                ? 'bg-[#0F8A5F] text-white'
                                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                            }`}
                          >
                            {ph}
                          </button>
                        ))}
                        <span className="shrink-0 text-slate-300">|</span>
                        {(['全部', '30天', '60天', '90天'] as const).map((win) => (
                          <button
                            key={win}
                            type="button"
                            aria-pressed={renewWindow === win}
                            onClick={() => setRenewWindow(win)}
                            className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium ${
                              renewWindow === win
                                ? 'bg-amber-50 text-[#B45309] ring-1 ring-amber-200'
                                : 'text-slate-500 hover:bg-slate-100'
                            }`}
                          >
                            {win === '全部' ? '全部到期' : `${win}内`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {projectTrack === 'sales' ? (
                    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                      {/* 手机端销售项目卡流 */}
                      <div className="divide-y divide-[#EDF2F7] md:hidden">
                        {filteredSalesProjects.length === 0 ? (
                          <div className="px-4 py-8 text-center text-slate-400">暂无销售项目</div>
                        ) : (
                          filteredSalesProjects.map((p) => (
                            <div
                              key={p.id}
                              role="button"
                          tabIndex={0}
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
                            event.preventDefault();
                            event.currentTarget.click();
                          }}
                              onClick={() => handleOpenProject(p.id)}
                              className="cursor-pointer space-y-2 px-3.5 py-3 active:bg-[#F5F8FF]"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex min-w-0 flex-1 items-center gap-1.5 font-semibold text-slate-900">
                                  {p.isKeyProject && (
                                    <KeyProjectBadge
                                      compact
                                      iron={p.operationMode === 'ironTriangle'}
                                    />
                                  )}
                                  <span className="line-clamp-2">{p.name}</span>
                                </div>
                                <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge value={p.projectStatus} />
                                <StatusBadge value={p.stage} />
                              </div>
                              <div className="flex items-center justify-between border-t border-[#F1F5F9] pt-2 text-[11px] tabular-nums">
                                <span className="font-bold text-slate-900">
                                  {canUnmaskAmount ? (
                                    <AmountCell value={p.expectedAmount} />
                                  ) : (
                                    <span className="font-mono text-slate-400">¥ ***,***</span>
                                  )}
                                </span>
                                <span className="text-slate-500">预签 {p.expectedSignDate}</span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="hidden overflow-x-auto md:block">
                        <table className="oa-table text-xs">
                          <thead>
                            <tr>
                              <th className="px-4 py-2.5">项目名称</th>
                              <th className="px-3 py-2.5">状态</th>
                              <th className="px-3 py-2.5">当前阶段</th>
                              <th className="px-3 py-2.5 text-right">预签金额</th>
                              <th className="px-4 py-2.5 text-right">预签日期</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredSalesProjects.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                                  暂无销售项目
                                </td>
                              </tr>
                            ) : (
                              filteredSalesProjects.map((p) => (
                                <tr
                                  key={p.id}
                                  onClick={() => handleOpenProject(p.id)}
                                  className="oa-row group cursor-pointer"
                                >
                                  <td className="px-4 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                                    <div className="flex items-center gap-1.5">
                                      {p.isKeyProject && (
                                        <KeyProjectBadge
                                          compact
                                          iron={p.operationMode === 'ironTriangle'}
                                        />
                                      )}
                                      <button type="button" className="break-words rounded text-left hover:underline">{p.name}</button>
                                      <ArrowUpRight className="h-3 w-3 shrink-0 text-slate-300 transition group-hover:text-[#2356D8]" />
                                    </div>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <StatusBadge value={p.projectStatus} />
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <StatusBadge value={p.stage} />
                                  </td>
                                  <td className="px-3 py-2.5 text-right">
                                    {canUnmaskAmount ? (
                                      <AmountCell value={p.expectedAmount} />
                                    ) : (
                                      <span className="font-mono text-slate-400">¥ ***,***</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                                    {p.expectedSignDate}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                      {/* 手机端续费项目卡流 */}
                      <div className="divide-y divide-[#EDF2F7] md:hidden">
                        {filteredRenewals.length === 0 ? (
                          <div className="px-4 py-8 text-center text-slate-400">
                            暂无到期续费商机
                          </div>
                        ) : (
                          filteredRenewals.map((r) => (
                            <div key={r.id} className="space-y-2 px-3.5 py-3">
                              <div className="flex items-start justify-between gap-2">
                                <span className="min-w-0 flex-1 font-semibold text-slate-900">
                                  {r.title}
                                </span>
                                <StatusBadge value={r.status} />
                              </div>
                              <div>
                                <CodeChip value={r.code} copyable={false} />
                              </div>
                              <div className="flex items-center justify-between border-t border-[#F1F5F9] pt-2 text-[11px] tabular-nums">
                                <span className="font-bold text-slate-900">
                                  {canUnmaskAmount ? (
                                    <AmountCell value={r.amount || 0} />
                                  ) : (
                                    <span className="font-mono text-slate-400">¥ ***,***</span>
                                  )}
                                </span>
                                <span className="font-semibold text-[#B45309]">
                                  到期 {r.expiryDate || r.date}
                                </span>
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="hidden overflow-x-auto md:block">
                        <table className="oa-table text-xs">
                          <thead>
                            <tr>
                              <th className="px-4 py-2.5">续费项目名称</th>
                              <th className="px-3 py-2.5">单据号</th>
                              <th className="px-3 py-2.5">把握度</th>
                              <th className="px-3 py-2.5 text-right">续费金额</th>
                              <th className="px-4 py-2.5 text-right">到期日</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredRenewals.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                                  暂无到期续费商机
                                </td>
                              </tr>
                            ) : (
                              filteredRenewals.map((r) => (
                                <tr key={r.id} className="oa-row">
                                  <td className="px-4 py-2.5 font-semibold text-slate-900">
                                    {r.title}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <CodeChip value={r.code} copyable={false} />
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <StatusBadge value={r.status} />
                                  </td>
                                  <td className="px-3 py-2.5 text-right">
                                    {canUnmaskAmount ? (
                                      <AmountCell value={r.amount || 0} />
                                    ) : (
                                      <span className="font-mono text-slate-400">¥ ***,***</span>
                                    )}
                                  </td>
                                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#B45309]">
                                    {r.expiryDate || r.date}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: 销售预测 */}
              {mainTab === 'forecast' && salesProjectsEnabled && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                  <div className="divide-y divide-[#EDF2F7] md:hidden">
                    {relatedProjects.filter((p) => p.projectStatus === '跟单中').length === 0 ? (
                      <div className="px-4 py-8 text-center text-slate-400">暂无在途销售预测</div>
                    ) : (
                      relatedProjects
                        .filter((p) => p.projectStatus === '跟单中')
                        .map((p) => (
                          <div
                            key={p.id}
                            role="button"
                          tabIndex={0}
                          onKeyDown={(event) => {
                            if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
                            event.preventDefault();
                            event.currentTarget.click();
                          }}
                            onClick={() => handleOpenProject(p.id)}
                            className="cursor-pointer space-y-2 px-3.5 py-3 active:bg-[#F5F8FF]"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="min-w-0 flex-1 font-semibold text-slate-900">
                                {p.name}
                              </span>
                              <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                                {p.forecastBucket || p.winStatus || '—'}
                              </span>
                              <StatusBadge value={p.stage} />
                            </div>
                            <div className="flex items-center justify-between border-t border-[#F1F5F9] pt-2 text-[11px] tabular-nums">
                              <span className="text-slate-500">
                                预计签约 {p.forecastMonth || p.expectedSignDate?.slice(0, 7) || '—'}
                              </span>
                              <span className="font-bold text-[#2356D8]">
                                {canUnmaskAmount
                                  ? `¥${(
                                      p.forecastAmountWan ??
                                      Number((safeNumber(p.expectedAmount, 0) / 10000).toFixed(1))
                                    ).toFixed(1)}万`
                                  : '***'}
                              </span>
                            </div>
                          </div>
                        ))
                    )}
                  </div>

                  <div className="hidden overflow-x-auto md:block">
                    <table className="oa-table text-xs">
                      <thead>
                        <tr>
                          <th className="px-4 py-2.5">商机项目</th>
                          <th className="px-3 py-2.5">预测分层</th>
                          <th className="px-3 py-2.5">预计签约月</th>
                          <th className="px-3 py-2.5">阶段</th>
                          <th className="px-4 py-2.5 text-right">预测金额</th>
                        </tr>
                      </thead>
                      <tbody>
                        {relatedProjects.filter((p) => p.projectStatus === '跟单中').length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                              暂无在途销售预测
                            </td>
                          </tr>
                        ) : (
                          relatedProjects
                            .filter((p) => p.projectStatus === '跟单中')
                            .map((p) => (
                              <tr
                                key={p.id}
                                onClick={() => handleOpenProject(p.id)}
                                className="oa-row group cursor-pointer"
                              >
                                <td className="px-4 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                                  <span className="inline-flex items-center gap-1">
                                    <button type="button" className="break-words rounded text-left hover:underline">{p.name}</button>
                                    <ArrowUpRight className="h-3 w-3 text-slate-300 transition group-hover:text-[#2356D8]" />
                                  </span>
                                </td>
                                <td className="px-3 py-2.5">
                                  <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                                    {p.forecastBucket || p.winStatus || '—'}
                                  </span>
                                </td>
                                <td className="px-3 py-2.5 tabular-nums text-slate-600">
                                  {p.forecastMonth || p.expectedSignDate?.slice(0, 7) || '—'}
                                </td>
                                <td className="px-3 py-2.5">
                                  <StatusBadge value={p.stage} />
                                </td>
                                <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                                  {canUnmaskAmount
                                    ? `¥${(
                                        p.forecastAmountWan ??
                                        Number((safeNumber(p.expectedAmount, 0) / 10000).toFixed(1))
                                      ).toFixed(1)}万`
                                    : '***'}
                                </td>
                              </tr>
                            ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 4: 销售合同 */}
              {mainTab === 'contracts' && contractsEnabled && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                  <div className="divide-y divide-[#EDF2F7] md:hidden">
                    {relatedContracts.length === 0 ? (
                      <div className="px-4 py-8 text-center text-slate-400">暂无销售合同</div>
                    ) : (
                      relatedContracts.map((c) => {
                        const collectPct = safePercent(
                          safeNumber(c.receivedAmount),
                          safeNumber(c.amount)
                        );
                        return (
                          <div key={c.id} className="space-y-2 px-3.5 py-3">
                            <div className="flex items-start justify-between gap-2">
                              <span className="min-w-0 flex-1 font-semibold text-slate-900">
                                {c.title}
                              </span>
                              <StatusBadge value={c.status} />
                            </div>
                            <div>
                              <CodeChip value={c.code} copyable={false} />
                            </div>
                            <div className="space-y-1.5 border-t border-[#F1F5F9] pt-2 text-[11px] tabular-nums">
                              <div className="flex items-center justify-between">
                                <span className="text-slate-500">合同金额</span>
                                <span className="font-bold text-slate-900">
                                  {canUnmaskAmount ? (
                                    <AmountCell value={c.amount || 0} />
                                  ) : (
                                    <span className="font-mono text-slate-400">¥ ***,***</span>
                                  )}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="shrink-0 text-slate-500">回款</span>
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                  <div
                                    className={`h-full rounded-full transition-[width] duration-300 ${
                                      collectPct >= 100 ? 'bg-[#0F8A5F]' : 'bg-[#2356D8]'
                                    }`}
                                    style={{ width: `${canUnmaskAmount ? Math.min(100, collectPct) : 0}%` }}
                                  />
                                </div>
                                <span className="shrink-0 font-semibold text-[#2356D8]">
                                  {canUnmaskAmount ? `${collectPct}%` : '***'}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="hidden overflow-x-auto md:block">
                    <table className="oa-table text-xs">
                      <thead>
                        <tr>
                          <th className="px-4 py-2.5">合同编码</th>
                          <th className="px-3 py-2.5">合同标题</th>
                          <th className="px-3 py-2.5">状态</th>
                          <th className="px-3 py-2.5 text-right">合同金额</th>
                          <th className="px-4 py-2.5 text-right">回款进度</th>
                        </tr>
                      </thead>
                      <tbody>
                        {relatedContracts.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                              暂无销售合同
                            </td>
                          </tr>
                        ) : (
                          relatedContracts.map((c) => (
                            <tr key={c.id} className="oa-row">
                              <td className="px-4 py-2.5">
                                <CodeChip value={c.code} copyable={false} />
                              </td>
                              <td className="px-3 py-2.5 font-semibold text-slate-900">{c.title}</td>
                              <td className="px-3 py-2.5">
                                <StatusBadge value={c.status} />
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                {canUnmaskAmount ? (
                                  <AmountCell value={c.amount || 0} />
                                ) : (
                                  <span className="font-mono text-slate-400">¥ ***,***</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                                {canUnmaskAmount
                                  ? safePercent(safeNumber(c.receivedAmount), safeNumber(c.amount)) + '%'
                                  : '***'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 5: 项目测试 */}
              {mainTab === 'tests' && deliveryEnabled && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                  <div className="divide-y divide-[#EDF2F7] md:hidden">
                    {relatedTests.length === 0 ? (
                      <div className="px-4 py-8 text-center text-slate-400">
                        暂无 POC 项目测试记录
                      </div>
                    ) : (
                      relatedTests.map((t) => {
                        const pct = safeNumber(t.progress, 0);
                        return (
                          <div key={t.id} className="space-y-2 px-3.5 py-3">
                            <div className="flex items-start justify-between gap-2">
                              <span className="min-w-0 flex-1 font-semibold text-slate-900">
                                {t.title}
                              </span>
                              <StatusBadge value={t.status} />
                            </div>
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-mono text-[#1D46B8]">{t.code}</span>
                              <span className="text-slate-500">技术：{t.pmpTechOwner || t.owner}</span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] tabular-nums">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-[#2356D8] transition-[width] duration-300"
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                              <span className="shrink-0 font-semibold text-slate-700">{pct}%</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="hidden overflow-x-auto md:block">
                    <table className="oa-table text-xs">
                      <thead>
                        <tr>
                          <th className="px-4 py-2.5">测试单号</th>
                          <th className="px-3 py-2.5">POC 测试项目</th>
                          <th className="px-3 py-2.5">技术负责人</th>
                          <th className="px-3 py-2.5 text-right">进度</th>
                          <th className="px-4 py-2.5 text-right">状态</th>
                        </tr>
                      </thead>
                      <tbody>
                        {relatedTests.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                              暂无 POC 项目测试记录
                            </td>
                          </tr>
                        ) : (
                          relatedTests.map((t) => (
                            <tr key={t.id} className="oa-row">
                              <td className="px-4 py-2.5 font-mono text-[11px] text-[#1D46B8]">
                                {t.code}
                              </td>
                              <td className="px-3 py-2.5 font-semibold text-slate-900">{t.title}</td>
                              <td className="px-3 py-2.5 text-slate-600">
                                {t.pmpTechOwner || t.owner}
                              </td>
                              <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                                {safeNumber(t.progress, 0)}%
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <StatusBadge value={t.status} />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 6: 项目交付 */}
              {mainTab === 'delivery' && deliveryEnabled && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                  <div className="divide-y divide-[#EDF2F7] md:hidden">
                    {relatedDeliveries.length === 0 ? (
                      <div className="px-4 py-8 text-center text-slate-400">暂无交付记录</div>
                    ) : (
                      relatedDeliveries.map((d) => {
                        const pct = safeNumber(d.progress, 0);
                        return (
                          <div key={d.id} className="space-y-2 px-3.5 py-3">
                            <div className="flex items-start justify-between gap-2">
                              <span className="min-w-0 flex-1 font-semibold text-slate-900">
                                {d.title}
                              </span>
                              <StatusBadge value={d.status} />
                            </div>
                            <div className="flex items-center justify-between text-[11px]">
                              <CodeChip value={d.code} copyable={false} />
                              <span className="text-slate-500">负责：{d.owner}</span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] tabular-nums">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-[#0F8A5F] transition-[width] duration-300"
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                              <span className="shrink-0 font-semibold text-[#0F8A5F]">{pct}%</span>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="hidden overflow-x-auto md:block">
                    <table className="oa-table text-xs">
                      <thead>
                        <tr>
                          <th className="px-4 py-2.5">交付编码</th>
                          <th className="px-3 py-2.5">交付项目</th>
                          <th className="px-3 py-2.5">当前阶段</th>
                          <th className="px-3 py-2.5">负责人</th>
                          <th className="px-4 py-2.5 text-right">完成度</th>
                        </tr>
                      </thead>
                      <tbody>
                        {relatedDeliveries.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                              暂无交付记录
                            </td>
                          </tr>
                        ) : (
                          relatedDeliveries.map((d) => (
                            <tr key={d.id} className="oa-row">
                              <td className="px-4 py-2.5">
                                <CodeChip value={d.code} copyable={false} />
                              </td>
                              <td className="px-3 py-2.5 font-semibold text-slate-900">{d.title}</td>
                              <td className="px-3 py-2.5">
                                <StatusBadge value={d.status} />
                              </td>
                              <td className="px-3 py-2.5 text-slate-600">{d.owner}</td>
                              <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#0F8A5F]">
                                {safeNumber(d.progress, 0)}%
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 7: 客户服务 & MSP */}
              {mainTab === 'service' && ticket400Enabled && (
                <ServiceEntitlementPanel key={customer.id} customerId={customer.id} customerName={customer.name} compact />
              )}
              {mainTab === 'service' && !serviceReady && (
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4" role="status">
                  {serviceError ? (
                    <div className="flex items-center justify-between gap-3 text-xs text-slate-600">
                      <span>{serviceError}</span>
                      <button
                        type="button"
                        className="oa-btn-ghost h-7 px-2.5 text-xs"
                        onClick={() => setServiceRefresh((n) => n + 1)}
                      >
                        重试
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3" aria-busy="true">
                      <div className="h-4 w-36 animate-pulse rounded bg-slate-200/80" />
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="flex items-center justify-between gap-3 border-t border-[#EDF2F7] pt-3">
                          <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-100" />
                          <div className="h-5 w-16 animate-pulse rounded-full bg-slate-100" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {mainTab === 'service' && serviceReady && (ticket400Enabled || mspEnabled) && (
                <div className="space-y-3">
                  {mspEnabled && (
                    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F2FAFC] px-3.5 py-2.5 sm:px-4">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="h-4 w-4 text-[#0E7490]" />
                          <span className="font-bold tabular-nums text-[#0E7490]">
                            MSP 技服工单（{relatedMsp.length} 单）
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setMspDispatchOpen(true)}
                          className="oa-btn-brand h-8 px-2.5 text-[11px] sm:h-7"
                        >
                          <Plus className="h-3 w-3" />
                          派发 MSP 工单
                        </button>
                      </div>
                      <div>
                        {/* 手机端 MSP 工单卡流 */}
                        <div className="divide-y divide-[#EDF2F7] md:hidden">
                          {relatedMsp.length === 0 ? (
                            <div className="px-4 py-6 text-center text-slate-400">暂无 MSP 工单</div>
                          ) : (
                            relatedMsp.map((t) => (
                              <div key={t.id} className="space-y-1.5 px-3 py-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <span className="min-w-0 flex-1 font-semibold text-slate-900">
                                    {t.title}
                                  </span>
                                  <StatusBadge value={t.status} />
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <CodeChip value={t.mspTicketNo || '—'} copyable={false} />
                                  <StatusBadge value={t.severity} />
                                  <span className="text-[11px] text-slate-500">{t.category}</span>
                                </div>
                                <div className="flex items-center justify-between text-[11px] tabular-nums text-slate-500">
                                  <span>
                                    {t.engineer} · {t.createdAt}
                                  </span>
                                  <span className="font-semibold text-slate-700">{t.workHours}h</span>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        <div className="hidden overflow-x-auto md:block">
                          <table className="oa-table text-xs">
                            <thead>
                              <tr>
                                <th className="px-3 py-2">MSP 单号</th>
                                <th className="px-3 py-2">工单标题与类别</th>
                                <th className="px-3 py-2">级别</th>
                                <th className="px-3 py-2">工程师</th>
                                <th className="px-3 py-2 text-right">工时</th>
                                <th className="px-3 py-2 text-right">状态</th>
                              </tr>
                            </thead>
                            <tbody>
                              {relatedMsp.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                                    暂无 MSP 工单
                                  </td>
                                </tr>
                              ) : (
                                relatedMsp.map((t) => (
                                  <tr key={t.id} className="oa-row">
                                    <td className="whitespace-nowrap px-3 py-2.5">
                                      <CodeChip value={t.mspTicketNo || '—'} copyable={false} />
                                    </td>
                                    <td className="px-3 py-2.5">
                                      <div className="font-semibold text-slate-900">{t.title}</div>
                                      <div className="text-[10.5px] text-slate-400">
                                        {t.category} · {t.createdAt}
                                      </div>
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2.5">
                                      <StatusBadge value={t.severity} />
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                                      {t.engineer}
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums">
                                      {t.workHours}h
                                    </td>
                                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                                      <StatusBadge value={t.status} />
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}

                  {ticket400Enabled && (
                    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-3.5 py-2.5 font-semibold tabular-nums text-slate-800 sm:px-4">
                        <span>400 售后与巡检工单（{related400.length} 单）</span>
                        {remoteService && (
                          <button
                            type="button"
                            onClick={() => {
                              setTicket400Title('');
                              setTicket400Open(true);
                            }}
                            className="oa-btn-ghost h-8 text-xs sm:h-7"
                          >
                            新建 400 工单
                          </button>
                        )}
                      </div>

                      {/* 手机端 400 工单卡流 */}
                      <div className="divide-y divide-[#EDF2F7] md:hidden">
                        {related400.length === 0 ? (
                          <div className="px-4 py-6 text-center text-slate-400">
                            暂无 400 工单或巡检记录
                          </div>
                        ) : (
                          related400.map((s) => (
                            <div key={s.id} className="space-y-1.5 px-3.5 py-2.5">
                              <div className="flex items-start justify-between gap-2">
                                <span className="min-w-0 flex-1 font-medium text-slate-900">
                                  {s.title}
                                </span>
                                <StatusBadge value={s.status} />
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <CodeChip value={s.code} copyable={false} />
                                <StatusBadge value={s.ticketSource || '400热线'} />
                              </div>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="hidden overflow-x-auto md:block">
                        <table className="oa-table text-xs">
                          <thead>
                            <tr>
                              <th className="px-4 py-2">工单号</th>
                              <th className="px-3 py-2">来源</th>
                              <th className="px-3 py-2">问题摘要</th>
                              <th className="px-4 py-2 text-right">状态</th>
                            </tr>
                          </thead>
                          <tbody>
                            {related400.length === 0 ? (
                              <tr>
                                <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                                  暂无 400 工单或巡检记录
                                </td>
                              </tr>
                            ) : (
                              related400.map((s) => (
                                <tr key={s.id} className="oa-row">
                                  <td className="px-4 py-2.5">
                                    <CodeChip value={s.code} copyable={false} />
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <StatusBadge value={s.ticketSource || '400热线'} />
                                  </td>
                                  <td className="px-3 py-2.5 font-medium text-slate-800">
                                    {s.title}
                                  </td>
                                  <td className="px-4 py-2.5 text-right">
                                    <StatusBadge value={s.status} />
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 8: 客户资产 */}
              {mainTab === 'assets' &&
                assetsEnabled &&
                (() => {
                  const brandList = Array.from(new Set(relatedAssets.map((a) => a.brand)));
                  const shownAssets =
                    assetBrandFilter === '全部'
                      ? relatedAssets
                      : relatedAssets.filter((a) => a.brand === assetBrandFilter);
                  const contractMap = new Map<string, typeof shownAssets>();
                  shownAssets.forEach((a) => {
                    const key = a.contractCode || '未关联合同';
                    const list = contractMap.get(key) || [];
                    list.push(a);
                    contractMap.set(key, list);
                  });
                  const contractGroups = Array.from(contractMap.entries());

                  return (
                    <div className="space-y-2.5">
                      {brandList.length > 0 && (
                        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                          <span className="text-[11px] font-medium tabular-nums text-slate-500">
                            共 {contractGroups.length} 份合同 · {shownAssets.length} 项设备
                          </span>
                          <div className="flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar sm:flex-wrap">
                            <button
                              type="button"
                              aria-pressed={assetBrandFilter === '全部'}
                              onClick={() => setAssetBrandFilter('全部')}
                              className={`shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                                assetBrandFilter === '全部'
                                  ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                  : 'bg-white text-slate-600 ring-1 ring-[#DCE3EE] hover:ring-[#93B4FD]'
                              }`}
                            >
                              全部品牌
                            </button>
                            {brandList.map((b) => (
                              <button
                                key={b}
                                type="button"
                                aria-pressed={assetBrandFilter === b}
                                onClick={() =>
                                  setAssetBrandFilter((cur) => (cur === b ? '全部' : b))
                                }
                                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-medium transition ${
                                  assetBrandFilter === b
                                    ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                                    : 'bg-white text-slate-600 ring-1 ring-[#DCE3EE] hover:ring-[#93B4FD]'
                                }`}
                              >
                                <VendorLogo brand={b} size="xs" />
                                <span>{b}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                        {contractGroups.length === 0 ? (
                          <div className="px-4 py-8 text-center text-slate-400">
                            暂无已登记设备资产
                          </div>
                        ) : (
                          contractGroups.map(([cCode, items]) => (
                            <div key={cCode} className="border-b border-[#E2E8F0] last:border-b-0">
                              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC] px-3.5 py-2 text-[11px] sm:px-4">
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-[#2356D8]" />
                                  <CodeChip value={cCode} copyable className="shrink-0" />
                                  {items[0]?.contractName && (
                                    <span className="truncate font-medium text-slate-700">
                                      {items[0].contractName}
                                    </span>
                                  )}
                                </div>
                                <span className="shrink-0 tabular-nums text-slate-400">
                                  {items.length} 项 · {items.reduce((s, i) => s + i.qty, 0)} 台
                                </span>
                              </div>

                              {/* 手机端资产设备卡流 */}
                              <div className="divide-y divide-[#EDF2F7] md:hidden">
                                {items.map((a) => (
                                  <div key={a.id} className="space-y-2 px-3.5 py-3">
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                          <VendorLogo brand={a.brand} size="xs" />
                                          <span className="truncate font-semibold text-slate-900">
                                            {a.productName}
                                          </span>
                                        </div>
                                        {a.spec && (
                                          <div className="mt-0.5 truncate font-mono text-[10.5px] text-slate-400">
                                            {a.spec}
                                          </div>
                                        )}
                                      </div>
                                      <StatusBadge value={a.status} />
                                    </div>
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2 text-[11px] tabular-nums">
                                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                        {a.snCode ? (
                                          <CodeChip value={a.snCode} copyable />
                                        ) : (
                                          <span className="font-mono text-slate-500">
                                            {a.gatewayId || '—'}
                                          </span>
                                        )}
                                        <span className="font-semibold text-slate-700">×{a.qty}</span>
                                      </div>
                                      <span className="shrink-0 text-slate-500">
                                        止 <strong className="text-slate-700">{a.serviceEnd}</strong>
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>

                              <div className="hidden overflow-x-auto md:block">
                                <table className="oa-table text-xs">
                                  <thead>
                                    <tr>
                                      <th className="px-4 py-2">产品与规格型号</th>
                                      <th className="px-3 py-2">品牌</th>
                                      <th className="px-3 py-2">SN 码 / 网关</th>
                                      <th className="px-3 py-2 text-right">数量</th>
                                      <th className="px-3 py-2">维保截止</th>
                                      <th className="px-4 py-2 text-right">状态</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {items.map((a) => (
                                      <tr key={a.id} className="oa-row">
                                        <td className="px-4 py-2.5">
                                          <div className="font-semibold text-slate-900">
                                            {a.productName}
                                          </div>
                                          <div className="font-mono text-[10.5px] text-slate-400">
                                            {a.spec}
                                          </div>
                                        </td>
                                        <td className="px-3 py-2.5">
                                          <VendorLogo brand={a.brand} size="xs" showName />
                                        </td>
                                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700">
                                          {[a.snCode, a.gatewayId].filter(Boolean).join(' / ') || '—'}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                                          {a.qty}
                                        </td>
                                        <td className="px-3 py-2.5 tabular-nums text-slate-600">
                                          {a.serviceEnd}
                                        </td>
                                        <td className="px-4 py-2.5 text-right">
                                          <StatusBadge value={a.status} />
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })()}

              {/* TAB 9: 工作明细 */}
              {mainTab === 'reports' && reportsEnabled && (
                <div className="space-y-2">
                  {relatedReports.length === 0 ? (
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-slate-400">
                      暂无关联工作日报
                    </div>
                  ) : (
                    relatedReports.map((r) => (
                      <div key={r.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <AvatarChip name={r.owner} showName size="sm" />
                            <span className="rounded bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                              {r.workType}
                            </span>
                            <span className="text-slate-400">{r.workMode}</span>
                          </div>
                          <span className="tabular-nums text-slate-400">{r.date}</span>
                        </div>
                        <div className="mt-2 whitespace-pre-wrap break-words leading-relaxed text-slate-700">{r.result}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
              </motion.div>
            </div>

            {/* 右侧动态时间轴 */}
            <aside className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5 lg:col-span-3">
              <div className="mb-3 flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                <span className="font-semibold text-slate-900">业务动态</span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-slate-500 ring-1 ring-[#E2E8F0]">
                  {dynamicFeed.length} 条
                </span>
              </div>
              <div className="space-y-3">
                {dynamicFeed.length === 0 ? (
                  <div className="py-6 text-center text-slate-400">暂无动态记录</div>
                ) : (
                  dynamicFeed.map((ev) => (
                    <div
                      key={ev.id}
                      className="relative pl-4 before:absolute before:left-1 before:top-1.5 before:h-2 before:w-2 before:rounded-full before:bg-[#2356D8]"
                    >
                      <div className="flex items-center justify-between gap-1 text-[10.5px]">
                        <span className="font-semibold text-[#1D46B8]">{ev.tag}</span>
                        <span className="tabular-nums text-slate-400">{ev.time}</span>
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-snug text-slate-700">
                        <span>{ev.text}</span>
                        {ev.amountSuffix && (
                          <span className="whitespace-nowrap tabular-nums">{ev.amountSuffix}</span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10.5px] text-slate-400">{ev.operator}</div>
                    </div>
                  ))
                )}
              </div>
            </aside>
          </div>
        </div>
      </Drawer>

      {/* 400 售后工单派发弹窗 */}
      <Modal
        open={ticket400Open && serviceReady && ticket400Enabled}
        onClose={closeTicket}
        title={`派发 400 工单 · ${customer.shortName || customer.name}`}
        footer={
          <>
            <button
              type="button"
              disabled={dispatching}
              onClick={closeTicket}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={dispatching || !ticket400Title.trim() || !serviceReady}
              onClick={() => void submitService('400')}
              className="oa-btn-brand text-xs"
            >
              {dispatching ? '派发中…' : '确认派发'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">工单标题 *</label>
            <Input
              aria-label="400 工单标题" disabled={dispatching}
              value={ticket400Title}
              onChange={(e) => setTicket400Title(e.target.value)}
              placeholder="如：核心防火墙策略割接支持"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">服务说明</label>
            <Input.TextArea
              rows={3}
              aria-label="服务说明" disabled={dispatching}
              value={ticket400Note}
              onChange={(e) => setTicket400Note(e.target.value)}
              placeholder="设备 SN 码、期望到场时间或远程接入方式"
            />
          </div>
        </div>
      </Modal>

      {/* MSP 技服工单派发弹窗 */}
      <Modal
        open={mspDispatchOpen && serviceReady && mspEnabled}
        onClose={closeMsp}
        title={`派发 MSP 工单 · ${customer.shortName || customer.name}`}
        footer={
          <>
            <button
              type="button"
              disabled={dispatching}
              onClick={closeMsp}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={dispatching || !mspTitle.trim() || !serviceReady}
              onClick={() => void submitService('msp')}
              className="oa-btn-brand text-xs"
            >
              {dispatching ? '提交中…' : '提交工单'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">工单标题 *</label>
            <Input
              aria-label="MSP 工单标题" disabled={dispatching}
              value={mspTitle}
              onChange={(e) => setMspTitle(e.target.value)}
              placeholder="如：出口防火墙策略排查与应急封禁"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">技服分类</label>
              <Select
                className="w-full"
                aria-label="技服分类" disabled={dispatching}
                value={mspCategory}
                onChange={(v) => setMspCategory(v)}
                options={MSP_CATEGORY_OPTIONS}
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">紧急级别</label>
              <Select
                className="w-full"
                aria-label="紧急级别" disabled={dispatching}
                value={mspSeverity}
                onChange={(v) => setMspSeverity(v)}
                options={MSP_SEVERITY_OPTIONS}
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* 铁三角团队配置弹窗 */}
      <Modal
        open={ironModalOpen}
        onClose={() => { if (!savingAction) setIronModalOpen(false); }}
        title={`铁三角团队 · ${customer.shortName || customer.name}`}
        tone="indigo"
        footer={
          <>
            {customer.isIronTriangle && (
              <button
                type="button"
                disabled={Boolean(savingAction)}
                onClick={() => void saveAction('remove', async () => {
                  if (!saved(await customerApi.updateCustomer(customer.id, { isIronTriangle: false }))) return;
                  setRemote360((prev) =>
                    prev?.customer
                      ? { ...prev, customer: { ...prev.customer, isIronTriangle: false } }
                      : prev
                  );
                  if (!remoteService) updateCustomer(customer.id, { isIronTriangle: false });
                  onUpdated?.();
                  setIronModalOpen(false);
                })}
                className="oa-btn-ghost mr-auto text-xs text-[#DC2626]"
              >
                {savingAction === 'remove' ? '移出中…' : '移出铁三角'}
              </button>
            )}
            <button
              type="button"
              disabled={Boolean(savingAction)}
              onClick={() => setIronModalOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={Boolean(savingAction) || staffState !== 'ready'}
              onClick={() => void saveAction('team', async () => {
                if (!ironPreSalesDraft || !ironAfterSalesDraft || ironPreSalesDraft === ironAfterSalesDraft) {
                  pushToast('请选择不同的售前与交付负责人', 'warning');
                  return;
                }
                const payload = {
                  preSalesOwner: ironPreSalesDraft.trim() || '',
                  afterSalesOwner: ironAfterSalesDraft.trim() || '',
                  admissionNote: ironNoteDraft,
                };
                if (!saved(await customerApi.promoteToIronTriangle(customer.id, payload))) return;
                setRemote360((prev) =>
                  prev?.customer
                    ? {
                        ...prev,
                        customer: {
                          ...prev.customer,
                          isIronTriangle: true,
                          preSalesOwner: payload.preSalesOwner,
                          afterSalesOwner: payload.afterSalesOwner,
                          ironTriangleAdmissionNote: payload.admissionNote,
                        },
                      }
                    : prev
                );
                if (!remoteService) promoteCustomersToIronTriangle([customer.id], payload);
                onUpdated?.();
                setIronModalOpen(false);
              })}
              className="oa-btn-brand text-xs"
            >
              {savingAction === 'team' ? '保存中…' : '保存配置'}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">准入依据</label>
            <Select
              className="w-full"
              aria-label="准入依据"
              value={ironNoteDraft}
              onChange={(v) => setIronNoteDraft(v)}
              options={ADMISSION_OPTIONS}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">售前专家 *</label>
              <Select
                className="w-full"
                showSearch
                optionFilterProp="label"
                aria-label="售前专家"
                placeholder="请选择售前专家"
                value={ironPreSalesDraft || undefined}
                loading={staffState === 'loading'}
                disabled={staffState !== 'ready' || Boolean(savingAction)}
                notFoundContent="未找到人员"
                onChange={(v) => setIronPreSalesDraft(v)}
                options={preSalesOptions}
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">交付 / 服务经理 *</label>
              <Select
                className="w-full"
                showSearch
                optionFilterProp="label"
                aria-label="交付或服务经理"
                placeholder="请选择交付负责人"
                value={ironAfterSalesDraft || undefined}
                loading={staffState === 'loading'}
                disabled={staffState !== 'ready' || Boolean(savingAction)}
                notFoundContent="未找到人员"
                onChange={(v) => setIronAfterSalesDraft(v)}
                options={afterSalesOptions}
              />
            </div>
          </div>
          {staffState === 'error' && (
            <div role="alert" className="flex items-center justify-between gap-2 text-[#B45309]">
              人员名单加载失败
              <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => setStaffRetry((v) => v + 1)}>重新加载</button>
            </div>
          )}
        </div>
      </Modal>

      {/* 签发与管理 KA 客户专属服务空间弹窗 */}
      <Modal
        open={spaceModalOpen}
        onClose={() => { if (!spaceIssuing) setSpaceModalOpen(false); }}
        title={`客户服务空间 · ${customer.shortName || customer.name}`}
        maxWidthClass="max-w-xl"
        footer={
          <button
            type="button"
            disabled={spaceIssuing}
            onClick={() => setSpaceModalOpen(false)}
            className="oa-btn-ghost text-xs"
          >
            关闭
          </button>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-medium text-slate-600">绑定联系人</label>
                <Select
                  aria-label="绑定联系人" disabled={spaceIssuing}
                  className="w-full"
                  placeholder="选择在职联系人"
                  allowClear
                  value={spaceContactId || undefined}
                  onChange={(val) => {
                    setSpaceContactId(val || '');
                    const picked = (customer.contacts || []).find((c) => c.id === val);
                    const digits = (picked?.phone || '').replace(/\D/g, '');
                    setSpacePhoneTail(digits.length >= 4 ? digits.slice(-4) : '');
                  }}
                  options={(customer.contacts || [])
                    .filter((c) => c.status !== '离职')
                    .map((c) => ({ value: c.id, label: `${c.name}${c.title ? ` · ${c.title}` : ''}` }))}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">核验手机后 4 位 *</label>
                <Input
                  aria-label="核验手机后四位" disabled={spaceIssuing} inputMode="numeric"
                  maxLength={4}
                  value={spacePhoneTail}
                  onChange={(e) => setSpacePhoneTail(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4 位数字"
                  className="font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">有效期</label>
                <Select
                  className="w-full"
                  aria-label="有效期" disabled={spaceIssuing}
                  value={spaceExpiresDays}
                  onChange={(v) => setSpaceExpiresDays(v)}
                  options={[
                    { value: 30, label: '30 天' },
                    { value: 90, label: '90 天' },
                    { value: 180, label: '180 天' },
                  ]}
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={spaceIssuing || spaceLoading}
                onClick={() => void handleIssueSpaceGrant()}
                className="oa-btn-brand h-8 px-3.5 text-xs disabled:opacity-60"
              >
                {spaceIssuing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5" />
                )}
                {spaceIssuing ? '生成中...' : '签发新访问码'}
              </button>
            </div>
          </div>

          {spaceLatestGrant && !spaceLatestGrant.revoked && (
            <div className="flex flex-col gap-3 rounded-xl border border-[#C7D8FE] bg-[#EEF3FF]/60 p-3.5 sm:flex-row sm:items-center">
              <div className="shrink-0 self-center rounded-lg border border-[#E2E8F0] bg-white p-2">
                <QrMatrixSvg value={spaceLatestGrant.url} size={96} />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#1D46B8]">新签发访问凭证</span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    有效期至 {spaceLatestGrant.expiresAt.slice(0, 10)}
                  </span>
                </div>
                <div className="flex items-center gap-2 rounded-lg border border-[#DCE4F0] bg-white px-2.5 py-1.5">
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-slate-700">
                    {spaceLatestGrant.url}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyFieldValue('space-url', spaceLatestGrant.url, '服务空间链接')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#EEF3FF] px-2 py-0.5 text-[11px] font-semibold text-[#2356D8]"
                  >
                    {copiedKey === 'space-url' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    {copiedKey === 'space-url' ? '已复制' : '复制链接'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg border border-[#DCE4F0] bg-white px-2.5 py-1 font-mono text-xs font-bold tracking-widest text-slate-900 tabular-nums">
                    口令 {spaceLatestGrant.accessPin}
                  </span>
                  <span className="rounded-lg border border-[#DCE4F0] bg-white px-2.5 py-1 font-mono text-[11px] text-slate-600 tabular-nums">
                    尾号 {spaceLatestGrant.contactPhoneTail}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      copyFieldValue(
                        'space-all',
                        `专属服务空间：${spaceLatestGrant.url}\n手机尾号：${spaceLatestGrant.contactPhoneTail}\n访问口令：${spaceLatestGrant.accessPin}`,
                        '链接与访问口令'
                      )
                    }
                    className="oa-btn-ghost h-7 px-2.5 text-[11px]"
                  >
                    <Copy className="h-3 w-3" />
                    一键复制发送文案
                  </button>
                  <a
                    href={spaceLatestGrant.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="oa-btn-ghost h-7 px-2.5 text-[11px] text-[#2356D8]"
                  >
                    <span>预览空间</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                </div>
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between font-semibold text-slate-700">
              <span>已签发记录</span>
              <span className="text-[11px] font-normal text-slate-400 tabular-nums">
                {spaceGrants.length} 条
              </span>
            </div>
            {spaceLoading ? (
              <div className="space-y-2 rounded-xl border border-[#E2E8F0] p-3" aria-busy="true">
                {[1, 2].map((i) => (
                  <span key={i} className="oa-skeleton block h-9 w-full rounded-lg" />
                ))}
              </div>
            ) : spaceGrants.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DCE3EE] py-6 text-center text-slate-400">
                暂未签发客户服务空间访问码
              </div>
            ) : (
              <div className="max-h-48 divide-y divide-[#EDF2F7] overflow-y-auto rounded-xl border border-[#E2E8F0]">
                {spaceGrants.map((g) => (
                  <div
                    key={g.grantId}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                          尾号 {g.contactPhoneTail}
                        </span>
                        {g.contactName && (
                          <span className="text-slate-500">{g.contactName}</span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                            g.revoked
                              ? 'bg-slate-100 text-slate-500'
                              : 'bg-emerald-50 text-[#0F8A5F]'
                          }`}
                        >
                          {g.revoked ? '已吊销' : '生效中'}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10.5px] text-slate-400 tabular-nums">
                        到期：{g.expiresAt.slice(0, 10)}
                      </div>
                    </div>
                    {!g.revoked && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {g.url && (
                          <button
                            type="button"
                            onClick={() => copyFieldValue(`grant-${g.grantId}`, g.url, '访问链接')}
                            className="oa-btn-ghost h-7 px-2 text-[11px]"
                          >
                            复制链接
                          </button>
                        )}
                        <Popconfirm
                          title="确认吊销该访问码？"
                          okText="确认吊销"
                          cancelText="取消"
                          onConfirm={() => handleRevokeSpaceGrant(g.grantId)}
                        >
                          <button
                            type="button"
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-medium text-[#DC2626] hover:bg-rose-100"
                          >
                            吊销
                          </button>
                        </Popconfirm>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* 调整年度产值目标弹窗 */}
      <Modal
        open={targetEditOpen}
        onClose={() => { if (!savingAction) setTargetEditOpen(false); }}
        title={`设定年度产值目标 · ${customer.shortName || customer.name}`}
        footer={
          <>
            <button
              type="button"
              disabled={Boolean(savingAction)}
              onClick={() => setTargetEditOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={Boolean(savingAction)}
              onClick={() => void saveAction('target', async () => {
                const val = Number(targetDraft);
                if (!Number.isFinite(val) || val <= 0) {
                  pushToast('请输入大于 0 的年度目标', 'warning');
                  return;
                }
                if (!saved(await customerApi.updateCustomer(customer.id, { annualTargetWan: val }))) return;
                setRemote360((prev) =>
                  prev?.customer
                    ? { ...prev, customer: { ...prev.customer, annualTargetWan: val } }
                    : prev
                );
                if (!remoteService) updateKaClientTarget(customer.id, val);
                else {
                  const refreshed = await customerApi.getCustomer360(customer.id);
                  if (refreshed.source === 'remote') setRemote360(refreshed.data);
                  else pushToast('目标已保存，请重新打开档案核对', 'warning');
                }
                onUpdated?.();
                setTargetEditOpen(false);
              })}
              className="oa-btn-brand text-xs"
            >
              {savingAction === 'target' ? '保存中…' : '保存目标'}
            </button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <label className="block font-medium text-slate-600">年度产值目标（万元）</label>
          <InputNumber
            aria-label="年度产值目标（万元）" disabled={Boolean(savingAction)}
            className="!w-full tabular-nums"
            min={1}
            step={50}
            value={targetDraft}
            onChange={(val) => setTargetDraft(val)}
            placeholder="例如：500"
          />
        </div>
      </Modal>
    </>
  );
};
