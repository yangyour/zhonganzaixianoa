import React, { useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  HardDrive,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  Target,
  Users,
} from 'lucide-react';
import type { EChartsOption } from 'echarts';
import { Drawer } from '@/components/common/Drawer';
import { EChart, OA_CHART_COLORS, createRichAxisTooltip, vGradient } from '@/components/common/EChart';
import { Modal } from '@/components/common/Modal';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { IronTriangleBadge, KeyProjectBadge, MspBadge, StarRatingChip } from '@/components/common/VisualBadges';
import { maskAmount, maskPhone } from '@/components/common/PermissionGuard';
import { DecisionTreeOrgChart } from '@/components/ui/DecisionTreeOrgChart';
import { AmountCell, CodeChip } from '@/components/ui/TableKit';
import { AvatarChip, ProgressBar } from '@/components/ui/StripeKit';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import type { CustomerRecord, MspSyncedTicket } from '@/types/oa';

interface Customer360DrawerProps {
  customerId: string | null;
  onClose: () => void;
  onOpenProject?: (projectId: string) => void;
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

export const Customer360Drawer: React.FC<Customer360DrawerProps> = ({
  customerId,
  onClose,
  onOpenProject,
}) => {
  const {
    customers,
    projects,
    hubData,
    mspTickets,
    customerAssets,
    dailyReports,
    genericData,
    updateCustomer,
    addCustomerContact,
    toggleCustomerFollow,
    create400Ticket,
    promoteCustomersToIronTriangle,
    updateKaClientTarget,
    dispatchMspTicket,
    hasPermission,
    isFeatureEnabled,
    pushToast,
  } = useOAStore();

  const [showMetrics, setShowMetrics] = useState(true);
  const [periodFilter, setPeriodFilter] = useState<'2026-Q4' | '2026-ALL' | '2025-ALL'>('2026-Q4');
  const [mainTab, setMainTab] = useState<MainTabKey>('main');
  const [mainSubTab, setMainSubTab] = useState<'info' | 'contacts' | 'expense' | 'target'>('info');
  const [projectTrack, setProjectTrack] = useState<'sales' | 'renewal'>('sales');
  const [salesFilter, setSalesFilter] = useState<'全部' | '跟单中' | '签约' | '丢单'>('全部');
  const [renewWindow, setRenewWindow] = useState<'全部' | '30天' | '60天' | '90天'>('全部');
  const [renewPhase, setRenewPhase] = useState<'全部' | '当前商机' | '历史续约' | '未来商机'>('全部');
  const [contactStatusFilter, setContactStatusFilter] = useState<'全部' | '在职' | '离职'>('全部');
  const [assetBrandFilter, setAssetBrandFilter] = useState<string>('全部');
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [ctName, setCtName] = useState('');
  const [ctDept, setCtDept] = useState('信息安全部');
  const [ctTitle, setCtTitle] = useState('部门经理');
  const [ctRole, setCtRole] = useState<'最终决策' | '商务决策' | '选型决策' | '商务评估' | '选型评估' | '普通参与'>('选型决策');
  const [ctStance, setCtStance] = useState<'教练' | '支持者' | '中立者' | '反对者'>('支持者');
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
  const [targetDraft, setTargetDraft] = useState('');
  const [ironModalOpen, setIronModalOpen] = useState(false);
  const [ironPreSalesDraft, setIronPreSalesDraft] = useState('李嘉豪');
  const [ironAfterSalesDraft, setIronAfterSalesDraft] = useState('何志伟');
  const [ironNoteDraft, setIronNoteDraft] = useState('金额阈值准入（年度产值/目标达标）');

  const customer: CustomerRecord | null = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const canUnmaskPhone = hasPermission('field:unmaskPhone');
  const canUnmaskAmount = hasPermission('field:unmaskAmount');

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
    if (!customer) return [];
    return (hubData.serviceManage || []).filter((s) => s.customer === customer.name);
  }, [hubData.serviceManage, customer]);

  const relatedMsp = useMemo(() => {
    if (!customer) return [];
    return mspTickets.filter(
      (t) => t.customerName === customer.name || (customer.code && t.customerCode === customer.code)
    );
  }, [mspTickets, customer]);

  const relatedAssets = useMemo(() => {
    if (!customer) return [];
    return customerAssets.filter((a) => a.customerName === customer.name);
  }, [customerAssets, customer]);

  const relatedReports = useMemo(() => {
    if (!customer) return [];
    const key = customer.shortName || customer.name.slice(0, 4);
    return dailyReports.filter((r) => customer.name.includes(r.customerShort) || r.customerShort.includes(key));
  }, [dailyReports, customer]);

  const summary = useMemo(() => {
    const scale = periodFilter === '2026-Q4' ? 1 : periodFilter === '2026-ALL' ? 1.45 : 0.92;
    const contractAmtWan = Number(
      (((relatedContracts.reduce((s, c) => s + (c.amount || 0), 0) || (customer?.totalAmount || 0) * 0.4) * scale) / 10000).toFixed(1)
    );
    const activePrj = relatedProjects.filter((p) => p.projectStatus === '跟单中');
    const activePrjWan = Number((activePrj.reduce((s, p) => s + p.expectedAmount, 0) / 10000).toFixed(1));
    const receivedAmtWan = Number(
      (relatedContracts.reduce((s, c) => s + (c.receivedAmount || 0), 0) / 10000).toFixed(1)
    );
    const serviceCount = related400.length + relatedMsp.length;
    const serviceHours = Number(
      (relatedMsp.reduce((s, t) => s + t.workHours, 0) + related400.length * 4).toFixed(1)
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
  }, [customer, periodFilter, related400, relatedContracts, relatedMsp, relatedProjects]);

  // 按当前商业套餐特性动态裁剪可见关联页签（保证阉割版无死链）
  const availableTabs = useMemo(() => {
    const all: { key: MainTabKey; label: string; count?: number; enabled: boolean }[] = [
      { key: 'main', label: '主信息', enabled: true },
      { key: 'projects', label: '项目信息', count: relatedProjects.length + relatedRenewals.length, enabled: isFeatureEnabled('sales.projects') },
      { key: 'forecast', label: '销售预测', count: relatedProjects.filter((p) => p.projectStatus === '跟单中').length, enabled: isFeatureEnabled('sales.projects') },
      { key: 'contracts', label: '销售合同', count: relatedContracts.length, enabled: isFeatureEnabled('commerce.salesContract') },
      { key: 'tests', label: '项目测试', count: relatedTests.length, enabled: isFeatureEnabled('consign.pmpDelivery') },
      { key: 'delivery', label: '项目交付', count: relatedDeliveries.length, enabled: isFeatureEnabled('consign.pmpDelivery') },
      { key: 'service', label: '客户服务 / MSP', count: related400.length + relatedMsp.length, enabled: isFeatureEnabled('consign.ticket400') || isFeatureEnabled('integration.msp') },
      { key: 'assets', label: '客户资产', count: relatedAssets.length, enabled: isFeatureEnabled('basics.asset') },
      { key: 'reports', label: '工作明细', count: relatedReports.length, enabled: isFeatureEnabled('synergy.dailyReport') },
    ];
    return all.filter((t) => t.enabled);
  }, [
    isFeatureEnabled,
    relatedAssets.length,
    relatedContracts.length,
    relatedDeliveries.length,
    related400.length,
    relatedMsp.length,
    relatedProjects,
    relatedRenewals.length,
    relatedReports.length,
    relatedTests.length,
  ]);

  const dynamicFeed = useMemo(() => {
    const events: { id: string; time: string; tag: string; text: string; operator: string }[] = [];
    relatedMsp.forEach((m) =>
      events.push({ id: m.id, time: m.createdAt, tag: 'MSP工单', text: `${m.mspTicketNo} · ${m.title}`, operator: m.engineer })
    );
    relatedContracts.forEach((c) =>
      events.push({ id: c.id, time: c.date, tag: '销售合同', text: `新增合同 ${c.code}（¥${((c.amount || 0) / 10000).toFixed(1)}万）`, operator: c.owner })
    );
    relatedProjects.forEach((p) =>
      events.push({ id: p.id, time: p.lastFollowAt, tag: '商机项目', text: `${p.name}（${p.stage}）`, operator: p.salesOwner })
    );
    relatedReports.forEach((r) =>
      events.push({ id: r.id, time: r.date, tag: '工作日报', text: `${r.workType}：${r.result.slice(0, 32)}`, operator: r.owner })
    );
    return events.sort((a, b) => b.time.localeCompare(a.time)).slice(0, 12);
  }, [relatedContracts, relatedMsp, relatedProjects, relatedReports]);

  if (!customer) return null;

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
  const filteredContacts = allContacts.filter((ct) =>
    contactStatusFilter === '全部' ? true : (ct.status || '在职') === contactStatusFilter
  );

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
              customer.revenueHistory.y2024,
              customer.revenueHistory.y2025,
              customer.revenueHistory.y2026,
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

  return (
    <>
      <Drawer
        open={Boolean(customer)}
        onClose={onClose}
        title={`${customer.name} (${customer.code || customer.id.toUpperCase()})`}
        subtitle={`${customer.industry1} · ${customer.industry2} · 销售：${customer.salesOwner}`}
        badge={<StatusBadge value={customer.tier} />}
        tone={customer.isIronTriangle ? 'indigo' : 'brand'}
        widthClass="max-w-6xl"
        headerExtra={
          <div className="flex items-center gap-1.5">
            {isFeatureEnabled('integration.erpFinance') && (
              <button
                type="button"
                onClick={() => pushToast(`已与 ERP 核对同步「${customer.name}」往来与开票档案`, 'success')}
                className="oa-btn-ghost h-7 px-2.5 text-[11px]"
              >
                对接 ERP
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (customer.isMspClient && isFeatureEnabled('integration.msp')) {
                  setMspDispatchOpen(true);
                } else {
                  setTicket400Title(`${customer.shortName || customer.name} 现场技术支持与排障工单`);
                  setTicket400Open(true);
                }
              }}
              className="oa-btn-brand h-7 px-2.5 text-[11px]"
            >
              {customer.isMspClient ? '派发 MSP 工单' : '派发工单'}
            </button>
            <button
              type="button"
              onClick={() => {
                setIronPreSalesDraft(customer.preSalesOwner || '李嘉豪');
                setIronAfterSalesDraft(customer.afterSalesOwner || '何志伟');
                setIronNoteDraft(customer.ironTriangleAdmissionNote || '金额阈值准入（年度产值/目标达标）');
                setIronModalOpen(true);
              }}
              className="oa-btn-ghost h-7 px-2.5 text-[11px]"
            >
              {customer.isIronTriangle ? '铁三角团队配置' : '转铁三角经营'}
            </button>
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
        <div className="space-y-4 text-xs">
          {/* 标签画像与资料完整度行 */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge value={customer.tier} />
              {customer.industryPosition && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-[#0F8A5F] ring-1 ring-emerald-200/80">
                  {customer.industryPosition}
                </span>
              )}
              {customer.isIronTriangle && (
                <IronTriangleBadge label="KA 铁三角" />
              )}
              {customer.isMspClient && (
                <MspBadge tenantCode={customer.mspTenantCode} />
              )}
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                {customer.isListed === '是' ? '上市企业' : '非上市'}
              </span>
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
              <ProgressBar value={customer.profileCompleteness ?? 82} tone="emerald" widthClass="w-24" />
            </div>
          </div>

          {/* 可收起客户分析 8 指标面板 */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-3.5 w-3.5 text-[#2356D8]" />
                <span className="font-semibold text-slate-900">经营概览</span>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={periodFilter}
                  onChange={(e) => setPeriodFilter(e.target.value as typeof periodFilter)}
                  className="oa-input h-7 w-auto py-0 text-[11px]"
                >
                  <option value="2026-Q4">2026 Q4（本季）</option>
                  <option value="2026-ALL">2026 全年</option>
                  <option value="2025-ALL">2025 全年</option>
                </select>
                <button
                  type="button"
                  onClick={() => setShowMetrics((v) => !v)}
                  className="text-[11px] font-medium text-[#2356D8] hover:underline"
                >
                  {showMetrics ? '收起' : '展开'}
                </button>
              </div>
            </div>

            {showMetrics && (
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                  <div className="text-[11px] text-slate-400">合同金额（万元）</div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-[#2356D8]">
                    {canUnmaskAmount ? summary.contractAmtWan : '***'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                  <div className="text-[11px] text-slate-400">合同数量（个）</div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                    {summary.contractCount}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                  <div className="text-[11px] text-slate-400">跟进中项目金额（万元）</div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-[#0F8A5F]">
                    {canUnmaskAmount ? summary.activePrjWan : '***'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                  <div className="text-[11px] text-slate-400">跟进中项目数（个）</div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                    {summary.activePrjCount}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                  <div className="text-[11px] text-slate-400">服务次数 / 工时（含MSP）</div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-[#0E7490]">
                    {summary.serviceCount}次 · {summary.serviceHours}h
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                  <div className="text-[11px] text-slate-400">已回款额（万元）</div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                    {canUnmaskAmount ? summary.receivedAmtWan : '***'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                  <div className="text-[11px] text-slate-400">KA 年度产值目标</div>
                  <div className="mt-0.5 text-base font-bold tabular-nums text-amber-600">
                    {customer.annualTargetWan ? `¥${customer.annualTargetWan}万` : '未设定'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] px-3 py-2">
                  <div className="text-[11px] text-slate-400">五维综合满意度</div>
                  <div className="mt-0.5 text-base font-bold text-amber-600">
                    <StarRatingChip score={customer.satisfaction} />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 主体双栏：左 9 业务页签 + 右侧数据动态时间轴 */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="space-y-3 lg:col-span-9">
              {/* 一级页签导航 */}
              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E2E8F0] bg-white p-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                {availableTabs.map((t) => {
                  const active = mainTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setMainTab(t.key)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-1 ring-[#C7D8FE]'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <span>{t.label}</span>
                      {t.count !== undefined && (
                        <span
                          className={`rounded-full px-1.5 py-0.2 text-[10px] tabular-nums ${
                            active ? 'bg-[#2356D8] text-white' : 'bg-slate-200/70 text-slate-500'
                          }`}
                        >
                          {t.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: 主信息（含企业档案/联系人决策树/报销/目标管理） */}
              {mainTab === 'main' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { key: 'info', label: '企业主信息与3年产值' },
                      { key: 'contacts', label: `联系人与决策树 (${customer.contacts?.length || 0})` },
                      { key: 'target', label: '客户年度业绩目标' },
                      { key: 'expense', label: '客户费用报销' },
                    ].map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setMainSubTab(s.key as typeof mainSubTab)}
                        className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                          mainSubTab === s.key
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  {mainSubTab === 'info' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:grid-cols-3">
                        <div><span className="text-slate-400">客户来源：</span><span className="font-medium text-slate-800">{customer.source || '自主拓展'}</span></div>
                        <div><span className="text-slate-400">采购偏好：</span><span className="font-medium text-slate-800">{customer.purchasePreference?.join(' / ') || '技术决策型'}</span></div>
                        <div><span className="text-slate-400">客情关系：</span><span className="font-medium text-[#1D46B8]">{customer.relationshipLevel || '有教练有合作'}</span></div>
                        <div><span className="text-slate-400">活跃周期：</span><span className="font-medium text-slate-800">{customer.lifecycleStatus || '成熟'}</span></div>
                        <div><span className="text-slate-400">回款习惯：</span><span className="font-medium text-[#0F8A5F]">{customer.paymentHabit || '准时兑付'}</span></div>
                        <div><span className="text-slate-400">企业规模：</span><span className="font-medium text-slate-800">{customer.scale || '1000人及以上'}</span></div>
                        <div><span className="text-slate-400">铁三角·销售：</span><span className="font-semibold text-slate-900">{customer.salesOwner}</span></div>
                        <div><span className="text-slate-400">铁三角·售前：</span><span className="font-semibold text-slate-900">{customer.preSalesOwner}</span></div>
                        <div><span className="text-slate-400">铁三角·售后：</span><span className="font-semibold text-slate-900">{customer.afterSalesOwner}</span></div>
                        <div className="col-span-2 sm:col-span-3"><span className="text-slate-400">办公地址：</span><span className="text-slate-700">{customer.address || '深圳市南山区'}</span></div>
                      </div>

                      {customer.isIronTriangle && isFeatureEnabled('sales.ironTriangle') && (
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
                                {relatedProjects.filter((p) => p.operationMode === 'ironTriangle').length} 个
                              </div>
                            </div>
                            <div className="px-3 py-1">
                              <div className="text-[10.5px] text-slate-400">内部教练</div>
                              <div className="mt-0.5 text-base font-bold tabular-nums text-[#0F8A5F]">
                                {(customer.contacts || []).filter((ct) => ct.stance === '教练' || ct.tendency === '教练').length} 位
                              </div>
                            </div>
                            <div className="px-3 py-1">
                              <div className="text-[10.5px] text-slate-400">在建交付</div>
                              <div className="mt-0.5 text-base font-bold tabular-nums text-slate-900">
                                {relatedDeliveries.filter((d) => d.status !== '完成').length} 项
                              </div>
                            </div>
                            <div className="px-3 py-1">
                              <div className="text-[10.5px] text-slate-400">待续保</div>
                              <div className="mt-0.5 text-base font-bold tabular-nums text-[#D97706]">
                                {relatedRenewals.length} 项
                              </div>
                            </div>
                          </div>
                          {relatedProjects.some((p) => p.operationMode === 'ironTriangle') && (
                            <div className="mt-3 border-t border-[#EDF2F7] pt-3">
                              <div className="mb-1.5 text-[11px] font-medium text-slate-500">重点项目</div>
                              <div className="flex flex-wrap gap-1.5">
                                {relatedProjects
                                  .filter((p) => p.operationMode === 'ironTriangle')
                                  .map((p) => (
                                    <button
                                      key={p.id}
                                      type="button"
                                      onClick={() => onOpenProject?.(p.id)}
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FAFBFD] px-2.5 py-1 text-[11px] font-medium text-slate-800 transition hover:border-[#2356D8] hover:bg-white hover:text-[#2356D8]"
                                    >
                                      <span className="font-mono text-[10px] font-bold text-[#3730A3]">
                                        {p.ironTriangleCode || p.code}
                                      </span>
                                      <span className="max-w-[180px] truncate">{p.name}</span>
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
                            <span className="font-semibold text-slate-900">近 3 年产值走势（万元）</span>
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ring-1 ring-inset ${
                                customer.revenueHistory.yoyRate >= 0
                                  ? 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80'
                                  : 'bg-rose-50 text-[#DC2626] ring-rose-200/80'
                              }`}
                            >
                              同比 {customer.revenueHistory.yoyRate >= 0 ? '+' : ''}
                              {customer.revenueHistory.yoyRate}%
                            </span>
                          </div>
                          <EChart option={revenueChartOption} height={156} />
                        </div>
                      )}
                    </div>
                  )}

                  {mainSubTab === 'contacts' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          {(['全部', '在职', '离职'] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setContactStatusFilter(st)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                                contactStatusFilter === st
                                  ? 'bg-[#2356D8] text-white'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              {st} ({allContacts.filter((c) => st === '全部' || (c.status || '在职') === st).length})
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
                          <input value={ctName} onChange={(e) => setCtName(e.target.value)} placeholder="姓名 *" className="oa-input h-8 py-1" />
                          <input value={ctDept} onChange={(e) => setCtDept(e.target.value)} placeholder="部门" className="oa-input h-8 py-1" />
                          <input value={ctTitle} onChange={(e) => setCtTitle(e.target.value)} placeholder="职务" className="oa-input h-8 py-1" />
                          <select value={ctRole} onChange={(e) => setCtRole(e.target.value as typeof ctRole)} className="oa-input h-8 py-1">
                            {(['最终决策', '商务决策', '选型决策', '商务评估', '选型评估', '普通参与'] as const).map((r) => (
                              <option key={r} value={r}>{r}</option>
                            ))}
                          </select>
                          <select value={ctStance} onChange={(e) => setCtStance(e.target.value as typeof ctStance)} className="oa-input h-8 py-1">
                            {(['教练', '支持者', '中立者', '反对者'] as const).map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                          <input value={ctPhone} onChange={(e) => setCtPhone(e.target.value)} placeholder="手机号" className="oa-input h-8 py-1" />
                          <select value={ctParentId} onChange={(e) => setCtParentId(e.target.value)} className="oa-input h-8 py-1 sm:col-span-4">
                            <option value="">无汇报上级（作为决策树根节点）</option>
                            {allContacts.map((p) => (
                              <option key={p.id} value={p.id}>汇报上级：{p.name}（{p.title}）</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              if (!ctName.trim()) return;
                              addCustomerContact(customer.id, {
                                name: ctName.trim(),
                                gender: '男',
                                dept: ctDept.trim() || '信息中心',
                                title: ctTitle.trim() || '负责人',
                                tendency: ctStance,
                                authority: ctRole,
                                decisionRole: ctRole,
                                stance: ctStance,
                                phone: ctPhone.trim() || '13800138000',
                                email: '',
                                status: '在职',
                                parentId: ctParentId || undefined,
                              });
                              setCtName('');
                              setCtPhone('');
                              setCtParentId('');
                              setAddContactOpen(false);
                            }}
                            className="oa-btn-brand h-8 justify-center sm:col-span-2"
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
                              <th className="px-4 py-2.5">状态</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredContacts.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                                  暂无符合条件的决策链联系人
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
                                  <td className="px-3 py-2.5 font-medium text-slate-800">{ct.decisionRole || ct.authority}</td>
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
                                      {ct.stance || ct.tendency}
                                    </span>
                                  </td>
                                  <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                                    {maskPhone(ct.phone, canUnmaskPhone)}
                                  </td>
                                  <td className="px-4 py-2.5">
                                    <StatusBadge value={ct.status || '在职'} />
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>

                      {/* 正交分支客户决策链组织关系图 */}
                      {allContacts.length > 0 && (
                        <DecisionTreeOrgChart
                          contacts={allContacts}
                          canUnmaskPhone={canUnmaskPhone}
                        />
                      )}
                    </div>
                  )}

                  {mainSubTab === 'target' && (
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                          <Target className="h-4 w-4 text-[#2356D8]" />
                          <span>KA 客户 2026 年度产值目标与实际达成</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setTargetDraft(String(customer.annualTargetWan || 300));
                            setTargetEditOpen(true);
                          }}
                          className="oa-btn-brand h-7 px-2.5 text-[11px]"
                        >
                          调整年度目标
                        </button>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-3">
                        <div className="rounded-lg bg-[#F8FAFC] p-3">
                          <div className="text-[11px] text-slate-400">2026 年度产值目标</div>
                          <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                            ¥{customer.annualTargetWan || 0} 万
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#F8FAFC] p-3">
                          <div className="text-[11px] text-slate-400">当年实际已签约产值</div>
                          <div className="mt-1 text-lg font-bold tabular-nums text-[#2356D8]">
                            ¥{customer.revenueHistory?.y2026 || summary.contractAmtWan} 万
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#F8FAFC] p-3">
                          <div className="text-[11px] text-slate-400">目标完成率</div>
                          <div className="mt-1 text-lg font-bold tabular-nums text-[#0F8A5F]">
                            {customer.annualTargetWan
                              ? `${Math.round(((customer.revenueHistory?.y2026 || summary.contractAmtWan) / customer.annualTargetWan) * 100)}%`
                              : '未定标'}
                          </div>
                        </div>
                      </div>
                      {customer.workPlanSummary && (
                        <div className="mt-3 rounded-lg bg-[#EEF3FF]/60 px-3 py-2 text-slate-700">
                          <strong>年度攻坚工作计划：</strong>{customer.workPlanSummary}
                        </div>
                      )}
                    </div>
                  )}

                  {mainSubTab === 'expense' && (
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
                                暂无关联该客户的费用报销记录
                              </td>
                            </tr>
                          ) : (
                            relatedExpenses.map((ex) => (
                              <tr key={ex.id} className="oa-row">
                                <td className="px-4 py-2.5 font-mono text-[11px] text-[#1D46B8]">{String(ex.code || ex.id)}</td>
                                <td className="px-3 py-2.5 font-medium text-slate-800">{String(ex.title || ex.type || '差旅及商务招待')}</td>
                                <td className="px-3 py-2.5 text-slate-600">{String(ex.owner || customer.salesOwner)}</td>
                                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                                  ¥{Number(ex.amount || 0).toLocaleString('zh-CN')}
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

              {/* TAB 2: 项目信息（严格区分 销售项目新签 vs 续费项目30/60/90天到期） */}
              {mainTab === 'projects' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setProjectTrack('sales')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          projectTrack === 'sales'
                            ? 'bg-[#2356D8] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        销售项目·新签 ({relatedProjects.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setProjectTrack('renewal')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          projectTrack === 'renewal'
                            ? 'bg-[#0F8A5F] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        续费项目·维保 ({relatedRenewals.length})
                      </button>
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
                                暂无符合条件的销售项目
                              </td>
                            </tr>
                          ) : (
                            filteredSalesProjects.map((p) => (
                              <tr
                                key={p.id}
                                onClick={() => onOpenProject?.(p.id)}
                                className="oa-row group cursor-pointer"
                              >
                                <td className="px-4 py-2.5 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                                  <div className="flex items-center gap-1.5">
                                    {p.isKeyProject && (
                                      <KeyProjectBadge compact iron={p.operationMode === 'ironTriangle'} />
                                    )}
                                    <span>{p.name}</span>
                                  </div>
                                </td>
                                <td className="px-3 py-2.5"><StatusBadge value={p.projectStatus} /></td>
                                <td className="px-3 py-2.5"><StatusBadge value={p.stage} /></td>
                                <td className="px-3 py-2.5 text-right">
                                  <AmountCell value={p.expectedAmount} />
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
                                暂无该时间窗口内到期的维保续费商机
                              </td>
                            </tr>
                          ) : (
                            filteredRenewals.map((r) => (
                              <tr key={r.id} className="oa-row">
                                <td className="px-4 py-2.5 font-semibold text-slate-900">{r.title}</td>
                                <td className="px-3 py-2.5"><CodeChip value={r.code} copyable={false} /></td>
                                <td className="px-3 py-2.5"><StatusBadge value={r.status} /></td>
                                <td className="px-3 py-2.5 text-right">
                                  <AmountCell value={r.amount || 0} />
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

              {/* TAB 3: 销售合同 */}
              {mainTab === 'contracts' && (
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
                        <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">暂无关联销售合同</td></tr>
                      ) : (
                        relatedContracts.map((c) => (
                          <tr key={c.id} className="oa-row">
                            <td className="px-4 py-2.5"><CodeChip value={c.code} copyable={false} /></td>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">{c.title}</td>
                            <td className="px-3 py-2.5"><StatusBadge value={c.status} /></td>
                            <td className="px-3 py-2.5 text-right">
                              {canUnmaskAmount ? <AmountCell value={c.amount || 0} /> : <span className="font-mono text-slate-400">¥ ***,***</span>}
                            </td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                              {c.progress || 0}%
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 4: 项目交付 */}
              {mainTab === 'delivery' && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                  <table className="oa-table text-xs">
                    <thead>
                      <tr>
                        <th className="px-4 py-2.5">交付编码</th>
                        <th className="px-3 py-2.5">交付项目</th>
                        <th className="px-3 py-2.5">当前 PMP 阶段</th>
                        <th className="px-3 py-2.5">负责人</th>
                        <th className="px-4 py-2.5 text-right">完成度</th>
                      </tr>
                    </thead>
                    <tbody>
                      {relatedDeliveries.length === 0 ? (
                        <tr><td colSpan={5} className="px-4 py-8 text-center text-slate-400">暂无关联交付单据</td></tr>
                      ) : (
                        relatedDeliveries.map((d) => (
                          <tr key={d.id} className="oa-row">
                            <td className="px-4 py-2.5"><CodeChip value={d.code} copyable={false} /></td>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">{d.title}</td>
                            <td className="px-3 py-2.5"><StatusBadge value={d.status} /></td>
                            <td className="px-3 py-2.5 text-slate-600">{d.owner}</td>
                            <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#0F8A5F]">{d.progress || 0}%</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 5: 客户服务 & MSP 平台实时穿透工单 */}
              {mainTab === 'service' && (
                <div className="space-y-3">
                  {isFeatureEnabled('integration.msp') && (
                    <div className="rounded-xl border border-cyan-200/90 bg-cyan-50/40 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ShieldAlert className="h-4 w-4 text-[#0E7490]" />
                          <span className="font-bold text-[#0E7490]">
                            外部 MSP 平台实时技服工单穿透（{relatedMsp.length} 单）
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setMspDispatchOpen(true)}
                          className="oa-btn-brand h-7 px-2.5 text-[11px]"
                        >
                          <Plus className="h-3 w-3" />
                          双向派发 MSP 技服工单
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
                                  该客户暂未产生 MSP 平台同步工单
                                </td>
                              </tr>
                            ) : (
                              relatedMsp.map((t) => (
                                <tr key={t.id} className="oa-row">
                                  <td className="whitespace-nowrap px-3 py-2.5"><CodeChip value={t.mspTicketNo} copyable={false} /></td>
                                  <td className="px-3 py-2.5">
                                    <div className="font-semibold text-slate-900">{t.title}</div>
                                    <div className="text-[10.5px] text-slate-400">{t.category} · {t.createdAt}</div>
                                  </td>
                                  <td className="whitespace-nowrap px-3 py-2.5"><StatusBadge value={t.severity} /></td>
                                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{t.engineer}</td>
                                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-medium">{t.workHours}h</td>
                                  <td className="whitespace-nowrap px-3 py-2.5 text-right"><StatusBadge value={t.status} /></td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                    <div className="border-b border-[#EDF2F7] px-4 py-2.5 font-semibold text-slate-800">
                      本地 400 售后与巡检工单（{related400.length} 单）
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
                          <tr><td colSpan={4} className="px-4 py-6 text-center text-slate-400">暂无本地 400 工单</td></tr>
                        ) : (
                          related400.map((s) => (
                            <tr key={s.id} className="oa-row">
                              <td className="px-4 py-2.5"><CodeChip value={s.code} copyable={false} /></td>
                              <td className="px-3 py-2.5"><StatusBadge value={s.ticketSource || '400热线'} /></td>
                              <td className="px-3 py-2.5 font-medium text-slate-800">{s.title}</td>
                              <td className="px-4 py-2.5 text-right"><StatusBadge value={s.status} /></td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 6: 客户资产（按合同清单归并呈现，品牌后置且按需筛选） */}
              {mainTab === 'assets' && (() => {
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
                        <span className="text-[11px] font-medium text-slate-500">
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
                          暂无已登记在保设备资产
                        </div>
                      ) : (
                        contractGroups.map(([cCode, items]) => (
                          <div key={cCode} className="border-b border-[#E2E8F0] last:border-b-0">
                            <div className="flex items-center justify-between gap-2 bg-[#F8FAFC] px-4 py-2 text-[11px] border-b border-[#EDF2F7]">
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
                                      <div className="font-semibold text-slate-900">{a.productName}</div>
                                      <div className="font-mono text-[10.5px] text-slate-400">{a.spec}</div>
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

              {/* TAB: 销售预测 */}
              {mainTab === 'forecast' && (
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
                            暂无在途销售预测商机
                          </td>
                        </tr>
                      ) : (
                        relatedProjects
                          .filter((p) => p.projectStatus === '跟单中')
                          .map((p) => (
                            <tr
                              key={p.id}
                              onClick={() => onOpenProject?.(p.id)}
                              className="oa-row cursor-pointer"
                            >
                              <td className="px-4 py-2.5 font-semibold text-slate-900">{p.name}</td>
                              <td className="px-3 py-2.5">
                                <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                                  {p.forecastBucket || '本月冲刺'}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 tabular-nums text-slate-600">
                                {p.forecastMonth || p.expectedSignDate.slice(0, 7)}
                              </td>
                              <td className="px-3 py-2.5"><StatusBadge value={p.stage} /></td>
                              <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                                ¥{(p.forecastAmountWan ?? Number((p.expectedAmount / 10000).toFixed(1))).toFixed(1)}万
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB: 项目测试 */}
              {mainTab === 'tests' && (
                <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white">
                  <table className="oa-table text-xs">
                    <thead>
                      <tr>
                        <th className="px-4 py-2.5">测试单号</th>
                        <th className="px-3 py-2.5">POC 测试项目名称</th>
                        <th className="px-3 py-2.5">技术负责人</th>
                        <th className="px-3 py-2.5 text-right">进度</th>
                        <th className="px-4 py-2.5 text-right">状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {relatedTests.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                            暂无关联 POC 项目测试任务
                          </td>
                        </tr>
                      ) : (
                        relatedTests.map((t) => (
                          <tr key={t.id} className="oa-row">
                            <td className="px-4 py-2.5 font-mono text-[11px] text-[#1D46B8]">{t.code}</td>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">{t.title}</td>
                            <td className="px-3 py-2.5 text-slate-600">{t.pmpTechOwner || t.owner}</td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{t.progress || 0}%</td>
                            <td className="px-4 py-2.5 text-right"><StatusBadge value={t.status} /></td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 7: 工作明细 */}
              {mainTab === 'reports' && (
                <div className="space-y-2">
                  {relatedReports.length === 0 ? (
                    <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-slate-400">
                      暂无关联工作日报记录
                    </div>
                  ) : (
                    relatedReports.map((r) => (
                      <div key={r.id} className="rounded-xl border border-[#E2E8F0] bg-white p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <AvatarChip name={r.owner} showName size="sm" />
                            <span className="rounded bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-medium text-[#1D46B8]">{r.workType}</span>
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

            {/* 右侧数据动态时间轴 */}
            <aside className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3.5 lg:col-span-3">
              <div className="mb-3 flex items-center justify-between border-b border-[#E2E8F0] pb-2">
                <span className="font-semibold text-slate-900">数据动态时间轴</span>
                <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-slate-500 ring-1 ring-[#E2E8F0]">
                  {dynamicFeed.length} 条
                </span>
              </div>
              <div className="space-y-3">
                {dynamicFeed.length === 0 ? (
                  <div className="py-6 text-center text-slate-400">暂无动态留痕</div>
                ) : (
                  dynamicFeed.map((ev) => (
                    <div key={ev.id} className="relative pl-4 before:absolute before:left-1 before:top-1.5 before:h-2 before:w-2 before:rounded-full before:bg-[#2356D8]">
                      <div className="flex items-center justify-between gap-1 text-[10.5px]">
                        <span className="font-semibold text-[#1D46B8]">{ev.tag}</span>
                        <span className="tabular-nums text-slate-400">{ev.time}</span>
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-snug text-slate-700">{ev.text}</div>
                      <div className="mt-0.5 text-[10.5px] text-slate-400">操作人：{ev.operator}</div>
                    </div>
                  ))
                )}
              </div>
            </aside>
          </div>
        </div>
      </Drawer>

      {/* 非 MSP 客户标准 400 服务工单派发弹窗 */}
      <Modal
        open={ticket400Open}
        onClose={() => setTicket400Open(false)}
        title={`派发 400 售后工单 · ${customer.shortName || customer.name}`}
        footer={
          <>
            <button type="button" onClick={() => setTicket400Open(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                if (!ticket400Title.trim()) return;
                create400Ticket({
                  customer: customer.name,
                  title: ticket400Title.trim(),
                  owner: customer.afterSalesOwner || '何志伟',
                  ticketSource: '400热线',
                  extra: ticket400Note.trim() || '由客户 360° 档案直接派发',
                });
                setTicket400Title('');
                setTicket400Note('');
                setTicket400Open(false);
                setMainTab('service');
              }}
              className="oa-btn-brand text-xs"
            >
              确认派发工单
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">工单标题 *</label>
            <input
              value={ticket400Title}
              onChange={(e) => setTicket400Title(e.target.value)}
              placeholder="如：核心防火墙策略割接支持"
              className="oa-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">现场故障或服务要求说明</label>
            <textarea
              rows={3}
              value={ticket400Note}
              onChange={(e) => setTicket400Note(e.target.value)}
              placeholder="填写设备 SN 码、期望到场时间或远程接入方式..."
              className="oa-input"
            />
          </div>
        </div>
      </Modal>

      {/* 双向派发 MSP 技服工单弹窗 */}
      <Modal
        open={mspDispatchOpen}
        onClose={() => setMspDispatchOpen(false)}
        title={`派发 MSP 工单 · ${customer.shortName || customer.name}`}
        footer={
          <>
            <button type="button" onClick={() => setMspDispatchOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                if (!mspTitle.trim()) return;
                dispatchMspTicket({
                  customerName: customer.name,
                  customerCode: customer.code || customer.id,
                  title: mspTitle.trim(),
                  category: mspCategory,
                  severity: mspSeverity,
                });
                setMspTitle('');
                setMspDispatchOpen(false);
                setMainTab('service');
              }}
              className="oa-btn-brand text-xs"
            >
              推送至 MSP 平台
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">工单标题与故障摘要 *</label>
            <input
              value={mspTitle}
              onChange={(e) => setMspTitle(e.target.value)}
              placeholder="如：核心出口防火墙规则策略排查与应急封禁"
              className="oa-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">技服分类</label>
              <select
                value={mspCategory}
                onChange={(e) => setMspCategory(e.target.value as MspSyncedTicket['category'])}
                className="oa-input"
              >
                <option value="威胁处置">威胁处置</option>
                <option value="漏洞修复">漏洞修复</option>
                <option value="驻场/远程巡检">驻场/远程巡检</option>
                <option value="安全策略变更">安全策略变更</option>
                <option value="重保值守">重保值守</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">紧急级别</label>
              <select
                value={mspSeverity}
                onChange={(e) => setMspSeverity(e.target.value as MspSyncedTicket['severity'])}
                className="oa-input"
              >
                <option value="紧急">紧急</option>
                <option value="高危">高危</option>
                <option value="中危">中危</option>
                <option value="常规">常规</option>
              </select>
            </div>
          </div>
        </div>
      </Modal>

      {/* KA 铁三角客户准入与团队配置弹窗 */}
      <Modal
        open={ironModalOpen}
        onClose={() => setIronModalOpen(false)}
        title={`铁三角团队配置 · ${customer.shortName || customer.name}`}
        footer={
          <>
            {customer.isIronTriangle && (
              <button
                type="button"
                onClick={() => {
                  updateCustomer(customer.id, { isIronTriangle: false });
                  setIronModalOpen(false);
                }}
                className="oa-btn-ghost mr-auto text-xs text-[#DC2626]"
              >
                移出铁三角池
              </button>
            )}
            <button type="button" onClick={() => setIronModalOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                promoteCustomersToIronTriangle([customer.id], {
                  preSalesOwner: ironPreSalesDraft.trim() || '李嘉豪',
                  afterSalesOwner: ironAfterSalesDraft.trim() || '何志伟',
                  admissionNote: ironNoteDraft,
                });
                setIronModalOpen(false);
              }}
              className="oa-btn-brand text-xs"
            >
              保存铁三角配置
            </button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">准入依据</label>
            <select
              value={ironNoteDraft}
              onChange={(e) => setIronNoteDraft(e.target.value)}
              className="oa-input"
            >
              <option value="金额阈值准入（年度产值/目标达标）">金额阈值准入（年度产值/目标达标）</option>
              <option value="战略标杆客户特批（经板块审核）">战略标杆客户特批（经板块审核）</option>
              <option value="高潜复购客户重点渗透">高潜复购客户重点渗透</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block font-medium text-slate-600">售前专家 *</label>
              <select
                value={ironPreSalesDraft}
                onChange={(e) => setIronPreSalesDraft(e.target.value)}
                className="oa-input"
              >
                {Array.from(
                  new Set([
                    ...ORG_EMPLOYEES.filter((e) => e.dept.includes('售前')).map((e) => e.name),
                    ironPreSalesDraft,
                  ])
                )
                  .filter(Boolean)
                  .map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">交付 / 大客户服务经理 *</label>
              <select
                value={ironAfterSalesDraft}
                onChange={(e) => setIronAfterSalesDraft(e.target.value)}
                className="oa-input"
              >
                {Array.from(
                  new Set([
                    ...ORG_EMPLOYEES.filter((e) => e.dept.includes('交付')).map((e) => e.name),
                    '孙立峰',
                    '陈小龙',
                    ironAfterSalesDraft,
                  ])
                )
                  .filter(Boolean)
                  .map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        </div>
      </Modal>

      {/* 调整 KA 年度目标弹窗 */}
      <Modal
        open={targetEditOpen}
        onClose={() => setTargetEditOpen(false)}
        title={`设定 KA 客户 2026 年度产值目标 · ${customer.shortName || customer.name}`}
        footer={
          <>
            <button type="button" onClick={() => setTargetEditOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              onClick={() => {
                const val = Number(targetDraft);
                if (!Number.isFinite(val) || val <= 0) return;
                updateKaClientTarget(customer.id, val);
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
          <input
            type="number"
            value={targetDraft}
            onChange={(e) => setTargetDraft(e.target.value)}
            placeholder="例如：500"
            className="oa-input"
          />
        </div>
      </Modal>
    </>
  );
};
