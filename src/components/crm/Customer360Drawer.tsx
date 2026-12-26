import { isRemoteApiMode } from '@/services/api/auth.api';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Input, InputNumber, Popconfirm, Select } from 'antd';
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Plus,
  ShieldAlert,
  Star,
  Target,
  Trash2,
} from 'lucide-react';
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
  StarRatingChip,
} from '@/components/common/VisualBadges';
import { maskAmount, maskPhone } from '@/components/common/PermissionGuard';
import {
  DecisionTreeOrgChart,
  type DecisionContactNode,
} from '@/components/ui/DecisionTreeOrgChart';
import { AmountCell, CodeChip } from '@/components/ui/TableKit';
import { AvatarChip, ProgressBar } from '@/components/ui/StripeKit';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import {
  customerApi,
  getCustomerCreditCode,
  maskCreditCode,
  safeNumber,
  safePercent,
  type Customer360Payload,
} from '@/services/api/customer.api';
import { API_MODE } from '@/services/http';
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

export const Customer360Drawer: React.FC<Customer360DrawerProps> = ({
  customerId,
  initialCustomer = null,
  onClose,
  onOpenProject,
  onUpdated,
}) => {
  const navigate = useNavigate();
  const {
    customers,
    projects,
    hubData,
    mspTickets,
    customerAssets,
    dailyReports,
    genericData,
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
  const [periodFilter, setPeriodFilter] = useState<'2026-Q4' | '2026-ALL' | '2025-ALL'>('2026-Q4');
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
  const [ctDept, setCtDept] = useState('信息安全部');
  const [ctTitle, setCtTitle] = useState('部门经理');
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
  const [targetDraft, setTargetDraft] = useState<number | null>(300);
  const [ironModalOpen, setIronModalOpen] = useState(false);
  const [ironPreSalesDraft, setIronPreSalesDraft] = useState('李嘉豪');
  const [ironAfterSalesDraft, setIronAfterSalesDraft] = useState('何志伟');
  const [ironNoteDraft, setIronNoteDraft] = useState(ADMISSION_OPTIONS[0].value);

  const storeCustomer: CustomerRecord | null = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const customer: CustomerRecord | null = useMemo(() => {
    const remote = remote360?.customer ?? null;
    if (remote && (!customerId || remote.id === customerId)) {
      const base = initialCustomer || storeCustomer;
      return {
        ...(base || {}),
        ...remote,
        contacts: remote.contacts ?? base?.contacts ?? [],
      };
    }
    if (isRemoteApiMode()) return null;
    return initialCustomer ?? storeCustomer;
  }, [remote360, customerId, initialCustomer, storeCustomer]);

  const handleOpenProject = (projectId: string) => {
    if (onOpenProject) {
      onOpenProject(projectId);
      return;
    }
    onClose();
    navigate(`/application/sales/projectManage?open=${encodeURIComponent(projectId)}`);
  };

  const canUnmaskPhone = hasPermission('field:unmaskPhone');
  const canUnmaskAmount = hasPermission('field:unmaskAmount');

  const salesProjectsEnabled = isFeatureEnabled('sales.projects');
  const renewalEnabled = isFeatureEnabled('operation.renewal');
  const contractsEnabled = isFeatureEnabled('commerce.salesContract');
  const deliveryEnabled = isFeatureEnabled('consign.pmpDelivery');
  const ticket400Enabled = isFeatureEnabled('consign.ticket400');
  const remoteService = API_MODE === 'remote';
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
  const erpEnabled = !isRemoteApiMode() && isFeatureEnabled('integration.erpFinance');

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
        fallback: { customer: initialCustomer ?? customers.find((c) => c.id === customerId) ?? null },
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
      .catch(() => {});
    return () => controller.abort();
  }, [customerId]);

  const relatedProjects = useMemo(() => {
    if (!customer) return [];
    return projects.filter((p) => p.customerName === customer.name);
  }, [projects, customer]);

  const relatedRenewals = useMemo(() => {
    if (!customer) return [];
    return (hubData.renewProject || []).filter(
      (r) => r.customer === customer.name || customer.name.includes(r.customer.slice(0, 4))
    );
  }, [hubData.renewProject, customer]);

  const relatedContracts = useMemo(() => {
    if (!customer) return [];
    return (hubData.salesContracts || []).filter((c) => c.customer === customer.name);
  }, [hubData.salesContracts, customer]);

  const relatedDeliveries = useMemo(() => {
    if (!customer) return [];
    return (hubData.projectDelivery || []).filter((d) => d.customer === customer.name);
  }, [hubData.projectDelivery, customer]);

  const relatedTests = useMemo(() => {
    if (!customer) return [];
    return (hubData.projectTest || []).filter((t) => t.customer === customer.name);
  }, [hubData.projectTest, customer]);

  const relatedExpenses = useMemo(() => {
    if (!customer) return [];
    const shortKey = customer.shortName || customer.name.slice(0, 4);
    return (genericData.lx_expense_account || []).filter(
      (ex) =>
        String(ex.customer || '').includes(shortKey) ||
        String(ex.title || '').includes(shortKey) ||
        String(ex.owner || '') === customer.salesOwner
    );
  }, [customer, genericData.lx_expense_account]);

  const related400 = useMemo(() => {
    if (remoteService) return service?.tickets ?? [];
    if (!customer) return [];
    return (hubData.serviceManage || []).filter((s) => s.customer === customer.name);
  }, [hubData.serviceManage, customer, remoteService, service]);

  const relatedMsp = useMemo(() => {
    if (remoteService) return service?.msp ?? [];
    if (!customer) return [];
    return mspTickets.filter(
      (t) => t.customerName === customer.name || (customer.code && t.customerCode === customer.code)
    );
  }, [mspTickets, customer, remoteService, service]);

  const relatedAssets = useMemo(() => {
    if (!customer) return [];
    return customerAssets.filter((a) => a.customerName === customer.name);
  }, [customerAssets, customer]);

  const relatedReports = useMemo(() => {
    if (!customer) return [];
    const key = customer.shortName || customer.name.slice(0, 4);
    return dailyReports.filter(
      (r) => customer.name.includes(r.customerShort) || r.customerShort.includes(key)
    );
  }, [dailyReports, customer]);

  const summary = useMemo(() => {
    const scale = periodFilter === '2026-Q4' ? 1 : periodFilter === '2026-ALL' ? 1.45 : 0.92;
    const rawContractTotal =
      relatedContracts.reduce((s, c) => s + safeNumber(c.amount, 0), 0) ||
      safeNumber(customer?.totalAmount, 0) * 0.4;
    const contractAmtWan = Number(((rawContractTotal * scale) / 10000).toFixed(1));
    const activePrj = relatedProjects.filter((p) => p.projectStatus === '跟单中');
    const activePrjWan = Number(
      (activePrj.reduce((s, p) => s + safeNumber(p.expectedAmount, 0), 0) / 10000).toFixed(1)
    );
    const receivedAmtWan = Number(
      (
        relatedContracts.reduce((s, c) => s + safeNumber(c.receivedAmount, 0), 0) / 10000
      ).toFixed(1)
    );
    const serviceCount =
      (ticket400Enabled ? related400.length : 0) + (mspEnabled ? relatedMsp.length : 0);
    const serviceHours = Number(
      (
        (mspEnabled ? relatedMsp.reduce((s, t) => s + safeNumber(t.workHours, 0), 0) : 0) +
        (remoteService ? service?.ticketHours ?? 0 : ticket400Enabled ? related400.length * 4 : 0)
      ).toFixed(1)
    );
    return {
      contractAmtWan,
      contractCount: relatedContracts.length || customer?.coopCount || 0,
      activePrjWan,
      activePrjCount: activePrj.length,
      serviceCount,
      serviceHours,
      receivedAmtWan,
    };
  }, [
    customer,
    periodFilter,
    related400,
    remoteService,
    service,
    relatedContracts,
    relatedMsp,
    relatedProjects,
    ticket400Enabled,
    mspEnabled,
  ]);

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
    remote360?.transfers,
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

  const preSalesOptions = useMemo(() => {
    const names = Array.from(
      new Set([
        ...ORG_EMPLOYEES.filter((e) => e.status === '在职' && e.dept.includes('售前')).map(
          (e) => e.name
        ),
        ironPreSalesDraft,
      ])
    ).filter(Boolean);
    return names.map((name) => ({ value: name, label: name }));
  }, [ironPreSalesDraft]);

  const afterSalesOptions = useMemo(() => {
    const names = Array.from(
      new Set([
        ...ORG_EMPLOYEES.filter((e) => e.status === '在职' && e.dept.includes('交付')).map(
          (e) => e.name
        ),
        '孙立峰',
        '陈小龙',
        ironAfterSalesDraft,
      ])
    ).filter(Boolean);
    return names.map((name) => ({ value: name, label: name }));
  }, [ironAfterSalesDraft]);

  if (!customer) return null;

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
    const days = r.daysToExpiry ?? 45;
    if (renewPhase === '历史续约' && (r.progress || 0) < 100) return false;
    if (renewPhase === '当前商机' && ((r.progress || 0) >= 100 || days > 90)) return false;
    if (renewPhase === '未来商机' && days <= 60) return false;
    if (renewWindow === '全部') return true;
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
      dept: payload.dept?.trim() || '信息中心',
      title: payload.title?.trim() || '负责人',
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
    if (!saved(res)) return;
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
    addCustomerContact(customer.id, nextPayload);
    onUpdated?.();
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

    if (!saved(await customerApi.upsertContactNode(customer.id, updatedItem))) return;
    const nextContacts = allContacts.map((c) => (c.id === id ? updatedItem : c));
    setRemote360((prev) =>
      prev?.customer ? { ...prev, customer: { ...prev.customer, contacts: nextContacts } } : prev
    );
    updateCustomer(customer.id, { contacts: nextContacts });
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
    updateCustomer(customer.id, { contacts: nextContacts });
    onUpdated?.();
  };

  const revenueChartOption: EChartsOption | null = customer.revenueHistory
    ? {
        grid: { left: 42, right: 16, top: 24, bottom: 26 },
        tooltip: createRichAxisTooltip({
          unit: '万',
          valueFormatter: (v) => (canUnmaskAmount ? `¥${v}万` : '***'),
        }),
        xAxis: {
          type: 'category',
          data: ['2024年', '2025年', '2026年'],
        },
        yAxis: {
          type: 'value',
          splitNumber: 3,
          axisLabel: {
            formatter: (v: number) => (canUnmaskAmount ? `${v}` : '***'),
          },
        },
        series: [
          {
            name: '年度产值',
            type: 'bar',
            barMaxWidth: 38,
            data: [
              safeNumber(customer.revenueHistory.y2024, 0),
              safeNumber(customer.revenueHistory.y2025, 0),
              safeNumber(customer.revenueHistory.y2026, 0),
            ].map((val, idx) => ({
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
              fontSize: 11,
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
  const metricItems: { label: string; value: React.ReactNode; valueCls?: string }[] = [];
  if (contractsEnabled) {
    metricItems.push(
      {
        label: '合同金额（万元）',
        value: canUnmaskAmount ? summary.contractAmtWan : '***',
        valueCls: 'text-[#2356D8]',
      },
      {
        label: '合同数量（个）',
        value: summary.contractCount,
        valueCls: 'text-slate-900',
      }
    );
  }
  if (salesProjectsEnabled) {
    metricItems.push(
      {
        label: '跟进项目金额（万元）',
        value: canUnmaskAmount ? summary.activePrjWan : '***',
        valueCls: 'text-[#0F8A5F]',
      },
      {
        label: '跟进中项目（个）',
        value: summary.activePrjCount,
        valueCls: 'text-slate-900',
      }
    );
  }
  if (ticket400Enabled || mspEnabled) {
    metricItems.push({
      label: mspEnabled ? '服务次数 / 工时（含MSP）' : '服务次数 / 工时',
      value: serviceReady ? `${summary.serviceCount}次 · ${summary.serviceHours}h` : '—',
      valueCls: 'text-[#0E7490]',
    });
  }
  if (contractsEnabled) {
    metricItems.push({
      label: '已回款额（万元）',
      value: canUnmaskAmount ? summary.receivedAmtWan : '***',
      valueCls: 'text-slate-900',
    });
  }
  if (targetEnabled) {
    metricItems.push({
      label: 'KA 年度产值目标',
      value: customer.annualTargetWan
        ? canUnmaskAmount
          ? `¥${customer.annualTargetWan}万`
          : '***'
        : '未设定',
      valueCls: 'text-[#D97706]',
    });
  }
  metricItems.push({
    label: '综合满意度',
    value: <StarRatingChip score={safeNumber(customer.satisfaction, 5.0)} />,
    valueCls: 'text-[#D97706]',
  });

  const y2026ActualWan = safeNumber(
    customer.revenueHistory?.y2026,
    summary.contractAmtWan
  );
  const targetAchievePct = safePercent(y2026ActualWan, safeNumber(customer.annualTargetWan, 0));

  const industrySubtitle =
    !customer.industry2 || customer.industry2.trim() === (customer.industry1 || '').trim()
      ? customer.industry1
      : `${customer.industry1} · ${customer.industry2}`;

  return (
    <>
      <Drawer
        open={Boolean(customer)}
        onClose={onClose}
        title={`${customer.name} (${customer.code || customer.id.toUpperCase()})`}
        subtitle={`${industrySubtitle ? `${industrySubtitle} · ` : ''}销售：${customer.salesOwner}`}
        badge={
          <span title={tierLabel}>
            <StatusBadge value={customer.tier} />
          </span>
        }
        tone={customer.isIronTriangle && ironTriangleEnabled ? 'indigo' : 'brand'}
        widthClass="max-w-6xl"
        bodyClassName="!py-3.5"
        headerExtra={
          <div className="flex items-center gap-1.5">
            {erpEnabled && (
              <button
                type="button"
                onClick={() =>
                  pushToast(`已核对同步「${customer.name}」ERP 往来与开票档案`, 'success')
                }
                className="oa-btn-ghost h-7 px-2.5 text-[11px]"
              >
                核对 ERP
              </button>
            )}
            {canDispatchService && (
              <button
                type="button"
                onClick={() => {
                  if (customer.isMspClient && mspEnabled) {
                    setMspDispatchOpen(true);
                  } else {
                    setTicket400Title(`${customer.shortName || customer.name} 现场技术支持工单`);
                    setTicket400Open(true);
                  }
                }}
                className="oa-btn-brand h-7 px-2.5 text-[11px]"
              >
                {customer.isMspClient && mspEnabled ? '派发 MSP 工单' : '派发工单'}
              </button>
            )}
            {ironTriangleEnabled && (
              <button
                type="button"
                onClick={() => {
                  setIronPreSalesDraft(customer.preSalesOwner || '李嘉豪');
                  setIronAfterSalesDraft(customer.afterSalesOwner || '何志伟');
                  setIronNoteDraft(
                    customer.ironTriangleAdmissionNote || ADMISSION_OPTIONS[0].value
                  );
                  setIronModalOpen(true);
                }}
                className="oa-btn-ghost h-7 px-2.5 text-[11px]"
              >
                {customer.isIronTriangle ? '铁三角团队' : '转铁三角'}
              </button>
            )}
            <button
              type="button"
              onClick={() => toggleCustomerFollow(customer.id)}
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
        }
      >
        <div className="space-y-3 text-xs">
          {/* 标签画像与资料完整度行 */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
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
                  {customer.isListed === '是' ? '上市企业' : '非上市'}
                </span>
              )}
              <span
                className={`ml-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  (customer.unfollowedDays || 0) > 15
                    ? 'bg-rose-50 text-[#DC2626] ring-1 ring-rose-200'
                    : 'bg-white text-slate-500 ring-1 ring-[#E2E8F0]'
                }`}
              >
                <Clock className="h-3 w-3" />
                未跟进 {customer.unfollowedDays ?? 3} 天
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-[11px] text-slate-400">资料完整度</span>
              <ProgressBar
                value={customer.profileCompleteness ?? 82}
                tone="emerald"
                widthClass="w-24"
              />
            </div>
          </div>

          {/* 可收起经营概览面板（默认收起，保证首屏空间优先展示业务页签与决策链关系图） */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                  <Activity className="h-3.5 w-3.5 text-[#2356D8]" />
                  经营概览
                </span>
                {!showMetrics && (
                  <div className="hidden flex-wrap items-center gap-3 text-[11px] tabular-nums text-slate-500 sm:flex">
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
                      <span>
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
              <div className="flex items-center gap-2">
                {showMetrics && (
                  <Select
                    size="small"
                    value={periodFilter}
                    onChange={(v) => setPeriodFilter(v)}
                    className="w-28"
                    options={[
                      { value: '2026-Q4', label: '2026 Q4' },
                      { value: '2026-ALL', label: '2026 全年' },
                      { value: '2025-ALL', label: '2025 全年' },
                    ]}
                  />
                )}
                <button
                  type="button"
                  onClick={() => setShowMetrics((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#2356D8] transition hover:bg-[#EEF3FF]"
                >
                  <span>{showMetrics ? '收起概览' : '展开概览'}</span>
                  {showMetrics ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            {showMetrics && (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {metricItems.map((item) => (
                  <div key={item.label} className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                    <div className="text-[11px] text-slate-400">{item.label}</div>
                    <div
                      className={`mt-0.5 text-base font-bold tabular-nums ${
                        item.valueCls || 'text-slate-900'
                      }`}
                    >
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 主体双栏：左 9 业务页签（按套餐裁剪）+ 右侧动态时间轴 */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-9">
              {/* 一级页签导航（9 签 100% 单行紧凑排布，严禁折行） */}
              <div className="flex flex-nowrap items-center gap-0.5 overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                {availableTabs.map((t) => {
                  const active = mainTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setMainTab(t.key)}
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition ${
                        active
                          ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]'
                          : 'text-slate-600 hover:bg-[#F3F6FA] hover:text-slate-900'
                      }`}
                    >
                      <span>{t.label}</span>
                      {t.count !== undefined && (
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[10px] leading-tight tabular-nums ${
                            active ? 'bg-[#2356D8] text-white' : 'bg-slate-200/75 text-slate-500'
                          }`}
                        >
                          {t.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: 主信息 */}
              {mainTab === 'main' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {availableMainSubTabs.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => {
                          setMainSubTab(s.key);
                          if (s.key === 'contacts') setShowMetrics(false);
                        }}
                        className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                          mainSubTab === s.key
                            ? 'bg-[#2356D8] text-white shadow-xs'
                            : 'bg-slate-100 text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  {mainSubTab === 'info' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:grid-cols-3">
                        <div>
                          <span className="text-slate-400">客户等级：</span>
                          <span className="font-semibold text-slate-800">{tierLabel}</span>
                        </div>
                        <div>
                          <span className="text-slate-400">客户来源：</span>
                          <span className="font-medium text-slate-800">
                            {customer.source || '自主拓展'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">采购偏好：</span>
                          <span className="font-medium text-slate-800">
                            {customer.purchasePreference?.join(' / ') || '技术决策型'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">客情关系：</span>
                          <span className="font-medium text-[#1D46B8]">
                            {customer.relationshipLevel || '有教练有合作'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">活跃周期：</span>
                          <span className="font-medium text-slate-800">
                            {customer.lifecycleStatus || '成熟'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">回款习惯：</span>
                          <span className="font-medium text-[#0F8A5F]">
                            {customer.paymentHabit || '准时兑付'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">企业规模：</span>
                          <span className="font-medium text-slate-800">
                            {customer.scale || '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">销售负责：</span>
                          <span className="font-semibold text-slate-900">
                            {customer.salesOwner}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">售前 / 售后：</span>
                          <span className="font-semibold text-slate-900">
                            {customer.preSalesOwner} / {customer.afterSalesOwner}
                          </span>
                        </div>
                        <div className="col-span-2 sm:col-span-3">
                          <span className="text-slate-400">统一社会信用代码：</span>
                          <span className="font-mono text-slate-700">
                            {maskCreditCode(creditCode, true)}
                          </span>
                        </div>
                        <div className="col-span-2 sm:col-span-3">
                          <span className="text-slate-400">办公地址：</span>
                          <span className="text-slate-700">
                            {customer.address || '—'}
                          </span>
                        </div>
                      </div>

                      {customer.isIronTriangle && ironTriangleEnabled && (
                        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-slate-900">铁三角协同</span>
                            <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-medium text-[#3730A3]">
                              {customer.ironTriangleAdmissionNote || '重点客户'}
                            </span>
                          </div>
                          <div className="mt-3 grid grid-cols-2 divide-y divide-[#EDF2F7] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                            <div className="px-3 py-1 first:pl-0">
                              <div className="text-[10.5px] text-slate-400">重点项目</div>
                              <div className="mt-0.5 text-base font-bold tabular-nums text-[#2356D8]">
                                {
                                  relatedProjects.filter((p) => p.operationMode === 'ironTriangle')
                                    .length
                                }{' '}
                                个
                              </div>
                            </div>
                            <div className="px-3 py-1">
                              <div className="text-[10.5px] text-slate-400">内部教练</div>
                              <div className="mt-0.5 text-base font-bold tabular-nums text-[#0F8A5F]">
                                {
                                  allContacts.filter(
                                    (ct) => ct.stance === '教练' || ct.tendency === '教练'
                                  ).length
                                }{' '}
                                位
                              </div>
                            </div>
                            <div className="px-3 py-1">
                              <div className="text-[10.5px] text-slate-400">在建交付</div>
                              <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                                {deliveryEnabled
                                  ? `${relatedDeliveries.filter((d) => d.status !== '完成').length} 项`
                                  : '—'}
                              </div>
                            </div>
                            <div className="px-3 py-1">
                              <div className="text-[10.5px] text-slate-400">待续保</div>
                              <div className="mt-0.5 text-base font-bold tabular-nums text-[#D97706]">
                                {renewalEnabled ? `${relatedRenewals.length} 项` : '—'}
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

                      {customer.revenueHistory && revenueChartOption && (
                        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                          <div className="mb-2 flex items-center justify-between">
                            <span className="font-semibold text-slate-900">
                              近 3 年产值走势（万元）
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${
                                safeNumber(customer.revenueHistory.yoyRate, 0) >= 0
                                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                                  : 'bg-rose-50 text-[#DC2626] ring-rose-200/80'
                              }`}
                            >
                              同比 {safeNumber(customer.revenueHistory.yoyRate, 0) >= 0 ? '+' : ''}
                              {safeNumber(customer.revenueHistory.yoyRate, 0)}%
                            </span>
                          </div>
                          <EChart option={revenueChartOption} height={156} />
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
                          onAddNode={handleAddDecisionNode}
                          onUpdateNode={handleUpdateDecisionNode}
                          onDeleteNode={handleDeleteDecisionNode}
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1">
                          {(['全部', '在职', '离职'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setContactStatusFilter(st)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums transition ${
                                contactStatusFilter === st
                                  ? 'bg-[#2356D8] text-white'
                                  : 'bg-slate-100 text-slate-600 hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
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
                          onClick={() => setAddContactOpen((v) => !v)}
                          className="oa-btn-brand h-7 px-2.5 text-[11px]"
                        >
                          {addContactOpen ? '收起表单' : '+ 添加联系人'}
                        </button>
                      </div>

                      {addContactOpen && (
                        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#C7D8FE] bg-[#F8FAFF] p-3 sm:grid-cols-6">
                          <Input
                            size="small"
                            value={ctName}
                            onChange={(e) => setCtName(e.target.value)}
                            placeholder="姓名 *"
                          />
                          <Input
                            size="small"
                            value={ctDept}
                            onChange={(e) => setCtDept(e.target.value)}
                            placeholder="部门"
                          />
                          <Input
                            size="small"
                            value={ctTitle}
                            onChange={(e) => setCtTitle(e.target.value)}
                            placeholder="职务"
                          />
                          <Select
                            size="small"
                            value={ctRole}
                            onChange={(v) => setCtRole(v)}
                            options={ROLE_OPTIONS}
                          />
                          <Select
                            size="small"
                            value={ctStance}
                            onChange={(v) => setCtStance(v)}
                            options={STANCE_OPTIONS}
                          />
                          <Input
                            size="small"
                            value={ctPhone}
                            onChange={(e) => setCtPhone(e.target.value)}
                            placeholder="手机号"
                          />
                          <Select
                            size="small"
                            allowClear
                            showSearch
                            optionFilterProp="label"
                            value={ctParentId || undefined}
                            onChange={(v) => setCtParentId(v || '')}
                            placeholder="汇报上级（留空为根节点）"
                            className="sm:col-span-4"
                            options={allContacts.map((p) => ({
                              value: p.id,
                              label: `汇报上级：${p.name}（${p.title}）`,
                            }))}
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              if (!ctName.trim()) {
                                pushToast('请输入联系人姓名', 'warning');
                                return;
                              }
                              await handleAddDecisionNode({
                                name: ctName.trim(),
                                dept: ctDept.trim() || '信息中心',
                                title: ctTitle.trim() || '负责人',
                                decisionRole: ctRole,
                                authority: ctRole,
                                stance: ctStance,
                                tendency: ctStance,
                                phone: ctPhone.trim(),
                                status: '在职',
                                parentId: ctParentId || undefined,
                              });
                              setCtName('');
                              setCtPhone('');
                              setCtParentId('');
                              setAddContactOpen(false);
                            }}
                            className="oa-btn-brand h-[30px] justify-center sm:col-span-2"
                          >
                            保存至决策树
                          </button>
                        </div>
                      )}

                      <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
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
                  )}

                  {mainSubTab === 'target' && targetEnabled && (
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                          <Target className="h-4 w-4 text-[#2356D8]" />
                          <span>2026 年度产值目标</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTargetDraft(customer.annualTargetWan || 300);
                            setTargetEditOpen(true);
                          }}
                          className="oa-btn-brand h-7 px-2.5 text-[11px]"
                        >
                          调整目标
                        </button>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-3">
                        <div className="rounded-lg bg-[#F8FAFC] p-3">
                          <div className="text-[11px] text-slate-400">年度产值目标</div>
                          <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                            {canUnmaskAmount ? `¥${customer.annualTargetWan || 0} 万` : '***'}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#F8FAFC] p-3">
                          <div className="text-[11px] text-slate-400">当年已签约产值</div>
                          <div className="mt-1 text-lg font-bold tabular-nums text-[#2356D8]">
                            {canUnmaskAmount ? `¥${y2026ActualWan} 万` : '***'}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#F8FAFC] p-3">
                          <div className="text-[11px] text-slate-400">目标完成率</div>
                          <div className="mt-1 text-lg font-bold tabular-nums text-[#0F8A5F]">
                            {customer.annualTargetWan ? `${targetAchievePct}%` : '未定标'}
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
                                  {String(ex.title || ex.type || '差旅及商务招待')}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600">
                                  {String(ex.owner || customer.salesOwner)}
                                </td>
                                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                                  {maskAmount(safeNumber(ex.amount, 0), canUnmaskAmount)}
                                </td>
                                <td className="px-4 py-2.5 text-right">
                                  <StatusBadge value={String(ex.status || '审批完成')} />
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: 项目信息 */}
              {mainTab === 'projects' && salesProjectsEnabled && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setProjectTrack('sales')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition ${
                          projectTrack === 'sales'
                            ? 'bg-[#2356D8] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        销售项目 ({relatedProjects.length})
                      </button>
                      {renewalEnabled && (
                        <button
                          type="button"
                          onClick={() => setProjectTrack('renewal')}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold tabular-nums transition ${
                            projectTrack === 'renewal'
                              ? 'bg-[#0F8A5F] text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          续费维保 ({relatedRenewals.length})
                        </button>
                      )}
                    </div>

                    {projectTrack === 'sales' ? (
                      <div className="flex items-center gap-1">
                        {(['全部', '跟单中', '签约', '丢单'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setSalesFilter(st)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                              salesFilter === st
                                ? 'bg-[#EEF3FF] text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                                : 'text-slate-500 hover:bg-slate-100'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(['全部', '当前商机', '历史续约', '未来商机'] as const).map((ph) => (
                          <button
                            key={ph}
                            type="button"
                            onClick={() => setRenewPhase(ph)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                              renewPhase === ph
                                ? 'bg-[#0F8A5F] text-white'
                                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                            }`}
                          >
                            {ph}
                          </button>
                        ))}
                        <span className="text-slate-300">|</span>
                        {(['全部', '30天', '60天', '90天'] as const).map((win) => (
                          <button
                            key={win}
                            type="button"
                            onClick={() => setRenewWindow(win)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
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
                                    <span>{p.name}</span>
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
                  ) : (
                    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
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
                  )}
                </div>
              )}

              {/* TAB 3: 销售预测 */}
              {mainTab === 'forecast' && salesProjectsEnabled && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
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
                                  <span>{p.name}</span>
                                  <ArrowUpRight className="h-3 w-3 text-slate-300 transition group-hover:text-[#2356D8]" />
                                </span>
                              </td>
                              <td className="px-3 py-2.5">
                                <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                                  {p.forecastBucket || '本月冲刺'}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 tabular-nums text-slate-600">
                                {p.forecastMonth || p.expectedSignDate.slice(0, 7)}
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
              )}

              {/* TAB 4: 销售合同 */}
              {mainTab === 'contracts' && contractsEnabled && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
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
                              {safeNumber(c.progress, 0)}%
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 5: 项目测试 */}
              {mainTab === 'tests' && deliveryEnabled && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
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
              )}

              {/* TAB 6: 项目交付 */}
              {mainTab === 'delivery' && deliveryEnabled && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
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
              )}

              {/* TAB 7: 客户服务 & MSP */}
              {mainTab === 'service' && !serviceReady && (
                <div className="flex items-center gap-3 p-5 text-sm text-slate-600" role="status">
                  {serviceError || '正在读取服务记录…'}
                  {serviceError && <button className="oa-btn-ghost text-xs" onClick={() => setServiceRefresh(n => n + 1)}>重试</button>}
                </div>
              )}
              {mainTab === 'service' && serviceReady && (ticket400Enabled || mspEnabled) && (
                <div className="space-y-3">
                  {mspEnabled && (
                    <div className="rounded-xl border border-cyan-200/90 bg-cyan-50/40 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="h-4 w-4 text-[#0E7490]" />
                          <span className="font-bold tabular-nums text-[#0E7490]">
                            MSP 技服工单（{relatedMsp.length} 单）
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setMspDispatchOpen(true)}
                          className="oa-btn-brand h-7 px-2.5 text-[11px]"
                        >
                          <Plus className="h-3 w-3" />
                          派发 MSP 工单
                        </button>
                      </div>
                      <div className="mt-2.5 overflow-hidden rounded-lg border border-[#E2E8F0] bg-white">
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
                  )}

                  {ticket400Enabled && (
                    <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                      <div className="border-b border-[#EDF2F7] px-4 py-2.5 font-semibold tabular-nums text-slate-800">
                        400 售后与巡检工单（{related400.length} 单）
                        {remoteService && (
                          <button type="button" onClick={() => { setTicket400Title(''); setTicket400Open(true); }}
                            className="oa-btn-ghost ml-2 h-7 text-xs">新建 400 工单</button>
                        )}
                      </div>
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
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium tabular-nums text-slate-500">
                            共 {contractGroups.length} 份合同 · {shownAssets.length} 项设备
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setAssetBrandFilter('全部')}
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                                assetBrandFilter === '全部'
                                  ? 'bg-[#2356D8] text-white'
                                  : 'bg-white text-slate-600 ring-1 ring-[#DCE3EE] hover:border-[#2356D8]'
                              }`}
                            >
                              全部品牌
                            </button>
                            {brandList.map((b) => (
                              <button
                                key={b}
                                type="button"
                                onClick={() =>
                                  setAssetBrandFilter((cur) => (cur === b ? '全部' : b))
                                }
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition ${
                                  assetBrandFilter === b
                                    ? 'bg-[#2356D8] text-white'
                                    : 'bg-white text-slate-600 ring-1 ring-[#DCE3EE] hover:border-[#2356D8]'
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
                              <div className="flex items-center justify-between gap-2 border-b border-[#EDF2F7] bg-[#F8FAFC] px-4 py-2 text-[11px]">
                                <div className="flex items-center gap-2">
                                  <FileText className="h-3.5 w-3.5 text-[#2356D8]" />
                                  <CodeChip value={cCode} copyable />
                                  {items[0]?.contractName && (
                                    <span className="font-medium text-slate-700">
                                      {items[0].contractName}
                                    </span>
                                  )}
                                </div>
                                <span className="tabular-nums text-slate-400">
                                  {items.length} 项 · {items.reduce((s, i) => s + i.qty, 0)} 台
                                </span>
                              </div>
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
                                        {a.snCode}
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
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AvatarChip name={r.owner} showName size="sm" />
                            <span className="rounded bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">
                              {r.workType}
                            </span>
                            <span className="text-slate-400">{r.workMode}</span>
                          </div>
                          <span className="tabular-nums text-slate-400">{r.date}</span>
                        </div>
                        <div className="mt-2 text-slate-700">{r.result}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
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
              确认派发
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">工单标题 *</label>
            <Input
              value={ticket400Title}
              onChange={(e) => setTicket400Title(e.target.value)}
              placeholder="如：核心防火墙策略割接支持"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">服务说明</label>
            <Input.TextArea
              rows={3}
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
              提交工单
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">工单标题 *</label>
            <Input
              value={mspTitle}
              onChange={(e) => setMspTitle(e.target.value)}
              placeholder="如：出口防火墙策略排查与应急封禁"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">技服分类</label>
              <Select
                className="w-full"
                value={mspCategory}
                onChange={(v) => setMspCategory(v)}
                options={MSP_CATEGORY_OPTIONS}
              />
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">紧急级别</label>
              <Select
                className="w-full"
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
        onClose={() => setIronModalOpen(false)}
        title={`铁三角团队 · ${customer.shortName || customer.name}`}
        tone="indigo"
        footer={
          <>
            {customer.isIronTriangle && (
              <button
                type="button"
                onClick={async () => {
                  if (!saved(await customerApi.updateCustomer(customer.id, { isIronTriangle: false }))) return;
                  setRemote360((prev) =>
                    prev?.customer
                      ? { ...prev, customer: { ...prev.customer, isIronTriangle: false } }
                      : prev
                  );
                  updateCustomer(customer.id, { isIronTriangle: false });
                  onUpdated?.();
                  setIronModalOpen(false);
                }}
                className="oa-btn-ghost mr-auto text-xs text-[#DC2626]"
              >
                移出铁三角
              </button>
            )}
            <button
              type="button"
              onClick={() => setIronModalOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              onClick={async () => {
                const payload = {
                  preSalesOwner: ironPreSalesDraft.trim() || '李嘉豪',
                  afterSalesOwner: ironAfterSalesDraft.trim() || '何志伟',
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
                promoteCustomersToIronTriangle([customer.id], payload);
                onUpdated?.();
                setIronModalOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              保存配置
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">准入依据</label>
            <Select
              className="w-full"
              value={ironNoteDraft}
              onChange={(v) => setIronNoteDraft(v)}
              options={ADMISSION_OPTIONS}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">售前专家 *</label>
              <Select
                className="w-full"
                showSearch
                optionFilterProp="label"
                value={ironPreSalesDraft}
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
                value={ironAfterSalesDraft}
                onChange={(v) => setIronAfterSalesDraft(v)}
                options={afterSalesOptions}
              />
            </div>
          </div>
        </div>
      </Modal>

      {/* 调整年度产值目标弹窗 */}
      <Modal
        open={targetEditOpen}
        onClose={() => setTargetEditOpen(false)}
        title={`设定年度产值目标 · ${customer.shortName || customer.name}`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setTargetEditOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              onClick={async () => {
                const val = Number(targetDraft);
                if (!Number.isFinite(val) || val <= 0) return;
                if (!saved(await customerApi.updateCustomer(customer.id, { annualTargetWan: val }))) return;
                setRemote360((prev) =>
                  prev?.customer
                    ? { ...prev, customer: { ...prev.customer, annualTargetWan: val } }
                    : prev
                );
                updateKaClientTarget(customer.id, val);
                onUpdated?.();
                setTargetEditOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              保存目标
            </button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <label className="block font-medium text-slate-600">年度产值目标（万元）</label>
          <InputNumber
            className="w-full tabular-nums"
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
