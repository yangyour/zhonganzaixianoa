import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRightLeft,
  Check,
  Clock,
  History,
  Plus,
  Send,
  Sparkles,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { recommendCustomerHandoverSuccessor } from '@/utils/hrAiEngine';
import { StatusBadge } from '@/components/common/StatusBadge';
import { IronTriangleBadge, MspBadge } from '@/components/common/VisualBadges';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { CustomerFormDrawer } from '@/components/forms/CustomerFormDrawer';
import { Customer360Drawer } from '@/components/crm/Customer360Drawer';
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
} from '@/components/ui/StripeKit';
import { CodeChip, TableEmptyState, TableFooter } from '@/components/ui/TableKit';
import type { CustomerClaimRequest, CustomerRecord, CustomerTransferRecord } from '@/types/oa';

export const CustomerArchivePage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    customers,
    projects,
    customerClaimRequests,
    customerTransfers,
    canViewRecord,
    requestCustomerClaim,
    handleCustomerClaim,
    handoverCustomers,
    isFeatureEnabled,
    pushToast,
  } = useOAStore();
  const { employees: hrEmployees } = useHRStore();

  const meName = user?.name || '向望俊';
  const canApproveOrHandoverAll = Boolean(
    user?.isAdmin || user?.personaId === 'director' || user?.role?.includes('主管') || user?.role?.includes('总监')
  );

  const [scopeTab, setScopeTab] = useState<'all' | 'mine' | 'others' | 'pendingHandover'>('all');
  const [deptFilter, setDeptFilter] = useState('全部部门');
  const [ownerFilter, setOwnerFilter] = useState('全部负责人');
  const [keyword, setKeyword] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [createOpen, setCreateOpen] = useState(false);
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);

  // 归属申请弹窗
  const [claimTarget, setClaimTarget] = useState<CustomerRecord | null>(null);
  const [claimReasonType, setClaimReasonType] = useState<CustomerClaimRequest['reasonType']>('已有关键人关系');
  const [claimDesc, setClaimDesc] = useState('');

  // 客户交接弹窗（支持离职全量交接或单/多选交接）
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverMode, setHandoverMode] = useState<'selected' | 'byOwner'>('selected');
  const [handoverFromOwner, setHandoverFromOwner] = useState('张晓明');
  const [handoverToOwner, setHandoverToOwner] = useState('王海洋');
  const [handoverReason, setHandoverReason] = useState<CustomerTransferRecord['reasonType']>('员工离职交接');
  const [handoverSyncProjects, setHandoverSyncProjects] = useState(true);
  const [handoverRemark, setHandoverRemark] = useState('');

  // 申请与交接历史抽屉
  const [recordsDrawerOpen, setRecordsDrawerOpen] = useState(false);
  const [recordsTab, setRecordsTab] = useState<'claims' | 'transfers'>('claims');

  const empMap = useMemo(() => {
    const map = new Map<string, (typeof ORG_EMPLOYEES)[number]>();
    ORG_EMPLOYEES.forEach((e) => map.set(e.name, e));
    return map;
  }, []);

  const departments = useMemo(() => {
    const set = new Set<string>();
    customers.forEach((c) => {
      const d = empMap.get(c.salesOwner)?.dept;
      if (d) set.add(d);
    });
    return ['全部部门', ...Array.from(set)];
  }, [customers, empMap]);

  const ownerOptions = useMemo(() => {
    const names = Array.from(new Set(customers.map((c) => c.salesOwner).filter(Boolean)));
    const filteredNames =
      deptFilter === '全部部门'
        ? names
        : names.filter((n) => empMap.get(n)?.dept === deptFilter);
    return ['全部负责人', ...filteredNames];
  }, [customers, deptFilter, empMap]);

  const activeSalesEmployees = useMemo(
    () =>
      ORG_EMPLOYEES.filter(
        (e) =>
          e.status === '在职' &&
          (e.dept.includes('销售') || e.dept.includes('总经办') || e.role.includes('销售'))
      ),
    []
  );

  const isResignedOwner = (ownerName: string) => empMap.get(ownerName)?.status === '已离职';
  const isDormant = (c: CustomerRecord) => (c.unfollowedDays ?? 0) >= 30 || isResignedOwner(c.salesOwner);

  const stats = useMemo(() => {
    const mine = customers.filter((c) => c.salesOwner === meName).length;
    const others = customers.filter((c) => c.salesOwner !== meName).length;
    const needHandover = customers.filter((c) => isDormant(c)).length;
    const pendingClaims = customerClaimRequests.filter((r) => r.status === '待审批').length;
    return { total: customers.length, mine, others, needHandover, pendingClaims };
  }, [customers, meName, customerClaimRequests, empMap]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return customers.filter((c) => {
      if (scopeTab === 'mine' && c.salesOwner !== meName) return false;
      if (scopeTab === 'others' && c.salesOwner === meName) return false;
      if (scopeTab === 'pendingHandover' && !isDormant(c)) return false;

      if (deptFilter !== '全部部门') {
        const d = empMap.get(c.salesOwner)?.dept || '';
        if (d !== deptFilter) return false;
      }
      if (ownerFilter !== '全部负责人' && c.salesOwner !== ownerFilter) return false;
      if (
        kw &&
        !c.name.toLowerCase().includes(kw) &&
        !(c.shortName || '').toLowerCase().includes(kw) &&
        !(c.code || '').toLowerCase().includes(kw) &&
        !c.salesOwner.toLowerCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [customers, scopeTab, meName, deptFilter, ownerFilter, keyword, empMap]);

  const openHandoverForSingle = (c: CustomerRecord) => {
    setSelectedIds([c.id]);
    setHandoverMode('selected');
    setHandoverFromOwner(c.salesOwner);
    setHandoverReason(isResignedOwner(c.salesOwner) ? '员工离职交接' : '调岗交接');
    const defaultReceiver =
      activeSalesEmployees.find((e) => e.name !== c.salesOwner)?.name || '王海洋';
    setHandoverToOwner(defaultReceiver);
    setHandoverRemark('');
    setHandoverOpen(true);
  };

  const openBatchHandover = () => {
    if (selectedIds.length > 0) {
      setHandoverMode('selected');
      const first = customers.find((c) => c.id === selectedIds[0]);
      if (first) setHandoverFromOwner(first.salesOwner);
    } else {
      setHandoverMode('byOwner');
      const resignedOwner = customers.find((c) => isResignedOwner(c.salesOwner))?.salesOwner;
      setHandoverFromOwner(resignedOwner || meName);
    }
    setHandoverReason('员工离职交接');
    setHandoverRemark('');
    setHandoverOpen(true);
  };

  const handoverTargetCustomers = useMemo(() => {
    if (handoverMode === 'byOwner') {
      return customers.filter((c) => c.salesOwner === handoverFromOwner);
    }
    return customers.filter((c) => selectedIds.includes(c.id));
  }, [handoverMode, handoverFromOwner, customers, selectedIds]);

  const handoverAffectedProjectsCount = useMemo(() => {
    const names = new Set(handoverTargetCustomers.map((c) => c.name));
    return projects.filter((p) => names.has(p.customerName) && p.projectStatus === '跟单中').length;
  }, [handoverTargetCustomers, projects]);

  const handoverRecs = useMemo(
    () =>
      recommendCustomerHandoverSuccessor({
        fromOwner: handoverFromOwner,
        targetCustomers: handoverTargetCustomers,
        allCustomers: customers,
        projects,
        employees: hrEmployees,
      }),
    [handoverFromOwner, handoverTargetCustomers, customers, projects, hrEmployees]
  );

  const submitClaim = () => {
    if (!claimTarget) return;
    if (!claimDesc.trim()) {
      pushToast('请简述您的客户关系或申请跟进理由', 'warning');
      return;
    }
    requestCustomerClaim({
      customerId: claimTarget.id,
      reasonType: claimReasonType,
      relationDesc: claimDesc.trim(),
    });
    setClaimTarget(null);
    setClaimDesc('');
  };

  const submitHandover = () => {
    if (handoverTargetCustomers.length === 0) {
      pushToast('当前没有待交接的客户', 'warning');
      return;
    }
    if (!handoverToOwner.trim()) {
      pushToast('请选择接收销售', 'warning');
      return;
    }
    handoverCustomers({
      customerIds: handoverTargetCustomers.map((c) => c.id),
      fromOwner: handoverFromOwner,
      toOwner: handoverToOwner,
      reasonType: handoverReason,
      syncActiveProjects: handoverSyncProjects,
      remark: handoverRemark,
    });
    setSelectedIds([]);
    setHandoverOpen(false);
  };

  const pendingClaimMap = useMemo(() => {
    const map = new Map<string, CustomerClaimRequest>();
    customerClaimRequests
      .filter((r) => r.status === '待审批')
      .forEach((r) => map.set(r.customerId, r));
    return map;
  }, [customerClaimRequests]);

  return (
    <PageShell>
      {/* 顶部精炼指标带（零重复标题横幅） */}
      <MetricBand cols={4}>
        <MetricTile
          label="全公司客户库"
          value={stats.total}
          unit="家"
          icon={<Users className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="我名下负责"
          value={stats.mine}
          unit={`他人跟进 ${stats.others} 家`}
          icon={<UserCheck className="h-3.5 w-3.5" />}
          tone="emerald"
        />
        <MetricTile
          label="待交接 / 沉默"
          value={stats.needHandover}
          unit="家可激活"
          icon={<UserMinus className="h-3.5 w-3.5" />}
          tone="amber"
          highlight={stats.needHandover > 0}
        />
        <MetricTile
          label="待审归属申请"
          value={stats.pendingClaims}
          unit={`累计交接 ${customerTransfers.length} 次`}
          icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
          tone="brand"
        />
      </MetricBand>

      {/* 单行筛选与查重/交接工具条 */}
      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            layoutId="cus-archive-scope"
            value={scopeTab}
            onChange={(v) => setScopeTab(v as typeof scopeTab)}
            options={[
              { value: 'all', label: '全公司客户', count: stats.total },
              { value: 'mine', label: '我负责的', count: stats.mine },
              { value: 'others', label: '他人跟进', count: stats.others },
              { value: 'pendingHandover', label: '待交接/沉默', count: stats.needHandover },
            ]}
          />
          <select
            value={deptFilter}
            onChange={(e) => {
              setDeptFilter(e.target.value);
              setOwnerFilter('全部负责人');
            }}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={ownerFilter}
            onChange={(e) => setOwnerFilter(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            {ownerOptions.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="查公司全称 / 编码 / 负责人"
            widthClass="w-52"
          />
          <button
            type="button"
            onClick={() => {
              setRecordsTab(stats.pendingClaims > 0 ? 'claims' : 'transfers');
              setRecordsDrawerOpen(true);
            }}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
          >
            <History className="h-3.5 w-3.5 text-[#2356D8]" />
            <span>申请与交接</span>
            {stats.pendingClaims > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[10px] font-bold text-white">
                {stats.pendingClaims}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={openBatchHandover}
            className="oa-btn-ghost h-8 px-2.5 text-xs"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 text-[#0F8A5F]" />
            <span>客户交接{selectedIds.length > 0 ? `(${selectedIds.length})` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="oa-btn-brand h-8 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新增客户
          </button>
        </div>
      </FilterToolbar>

      {/* 全公司客户查重、归属申请与交接台账 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table w-full text-xs">
            <thead>
              <tr>
                <th className="w-8 pl-3.5 pr-1 py-2.5">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selectedIds.length === filtered.length}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? filtered.map((c) => c.id) : [])
                    }
                    className="rounded border-[#CBD5E1]"
                  />
                </th>
                <th className="px-2 py-2.5">客户名称与行业</th>
                <th className="whitespace-nowrap px-2 py-2.5">归属与部门</th>
                <th className="whitespace-nowrap px-2 py-2.5">跟进状态</th>
                <th className="whitespace-nowrap px-2 py-2.5">层级</th>
                <th className="whitespace-nowrap px-2 py-2.5 text-center">项目</th>
                <th className="whitespace-nowrap px-2 py-2.5">最近跟进</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title="未查到匹配客户，可直接新建建档"
                  onReset={
                    keyword || deptFilter !== '全部部门' || ownerFilter !== '全部负责人'
                      ? () => {
                          setKeyword('');
                          setDeptFilter('全部部门');
                          setOwnerFilter('全部负责人');
                          setScopeTab('all');
                        }
                      : undefined
                  }
                />
              ) : (
                filtered.map((c) => {
                  const emp = empMap.get(c.salesOwner);
                  const resigned = emp?.status === '已离职';
                  const unfollowed = c.unfollowedDays ?? 0;
                  const isMine = c.salesOwner === meName;
                  const activeProjCount = projects.filter(
                    (p) => p.customerName === c.name && p.projectStatus === '跟单中'
                  ).length;
                  const pendingReq = pendingClaimMap.get(c.id);
                  const canViewDetail = canViewRecord(c);

                  return (
                    <tr
                      key={c.id}
                      onClick={() => {
                        if (canViewDetail) {
                          setActiveCustomerId(c.id);
                        } else {
                          setClaimTarget(c);
                        }
                      }}
                      className="oa-row group cursor-pointer"
                    >
                      <td className="pl-3.5 pr-1 py-2.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked
                                ? [...prev, c.id]
                                : prev.filter((id) => id !== c.id)
                            )
                          }
                          className="rounded border-[#CBD5E1]"
                        />
                      </td>
                      <td className="max-w-[205px] px-2 py-2.5">
                        <div className="flex items-center gap-1 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          <span className="truncate" title={c.name}>
                            {c.name}
                          </span>
                          {c.isIronTriangle && <IronTriangleBadge compact />}
                          {c.isMspClient && <MspBadge compact />}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-slate-400">
                          <span className="font-mono">{c.code || c.id.toUpperCase()}</span>
                          <span>· {c.industry1}</span>
                        </div>
                      </td>
                      <td className="max-w-[165px] px-2 py-2.5">
                        <div className="flex items-center gap-1">
                          <AvatarChip name={c.salesOwner} showName size="sm" />
                          {isMine && (
                            <span className="shrink-0 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1D46B8]">
                              我
                            </span>
                          )}
                          {resigned && (
                            <span className="shrink-0 rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                              离职
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-slate-400" title={emp?.dept || '销售一部'}>
                          {(emp?.dept || '销售一部').replace(/（.*?）/, '')}
                          {emp?.manager && emp.manager !== '-' ? ` · ${emp.manager}` : ''}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        {resigned ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                            <UserMinus className="h-3 w-3" />
                            待交接
                          </span>
                        ) : unfollowed >= 30 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200">
                            <Clock className="h-3 w-3" />
                            沉默 {unfollowed}天
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200">
                            跟进中
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5">
                        <StatusBadge value={c.tier} />
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 text-center">
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            activeProjCount > 0
                              ? 'bg-[#EEF3FF] text-[#1D46B8]'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {activeProjCount}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2 py-2.5 tabular-nums text-slate-500">
                        <div>{c.lastVisitAt}</div>
                        <div className="text-[10.5px] text-slate-400">{unfollowed}天前</div>
                      </td>
                      <td
                        className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {pendingReq ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRecordsTab('claims');
                                setRecordsDrawerOpen(true);
                              }}
                              className="rounded-full bg-amber-50 px-2 py-1 text-[10.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200 hover:bg-amber-100"
                            >
                              审批中
                            </button>
                          ) : !isMine ? (
                            <ActionPill
                              onClick={() => {
                                setClaimTarget(c);
                                setClaimReasonType(resigned ? '原负责人长期未跟进' : '已有关键人关系');
                                setClaimDesc('');
                              }}
                            >
                              <Send className="h-3 w-3" />
                              申请归属
                            </ActionPill>
                          ) : null}

                          {(isMine || canApproveOrHandoverAll || resigned) && (
                            <button
                              type="button"
                              onClick={() => openHandoverForSingle(c)}
                              className="rounded-full border border-[#DCE3EE] bg-white px-2 py-1 text-[10.5px] font-medium text-slate-600 transition hover:border-[#2356D8] hover:text-[#1D46B8]"
                            >
                              交接
                            </button>
                          )}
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
          total={customers.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '我负责', value: `${stats.mine} 家`, tone: 'brand' },
            { label: '待交接/沉默', value: `${stats.needHandover} 家`, tone: 'rose' },
          ]}
        />
      </DataTableCard>

      {/* 客户归属申请弹窗（找谁申请划转到自己名下） */}
      <Modal
        open={Boolean(claimTarget)}
        onClose={() => setClaimTarget(null)}
        title="申请客户归属划转"
        subtitle={claimTarget ? `${claimTarget.name} · 当前归属：${claimTarget.salesOwner}` : ''}
        footer={
          <>
            <button type="button" onClick={() => setClaimTarget(null)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" onClick={submitClaim} className="oa-btn-brand text-xs">
              提交归属申请
            </button>
          </>
        }
      >
        {claimTarget && (
          <div className="space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3">
              <div>
                <div className="text-[11px] text-slate-400">当前负责人</div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  {claimTarget.salesOwner}（{(empMap.get(claimTarget.salesOwner)?.dept || '销售一部').replace(/（.*?）/, '')}）
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">审批人（找谁审批）</div>
                <div className="mt-0.5 font-semibold text-[#1D46B8]">
                  {(() => {
                    const m = empMap.get(claimTarget.salesOwner)?.manager;
                    return m && m !== '-' ? m : '陈志远';
                  })()}
                  <span className="ml-1 font-normal text-slate-400">· 部门主管</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">最近跟进时间</div>
                <div className="mt-0.5 font-medium tabular-nums text-slate-700">
                  {claimTarget.lastVisitAt}（{claimTarget.unfollowedDays ?? 0} 天前）
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">当前在跟商机</div>
                <div className="mt-0.5 font-medium tabular-nums text-slate-700">
                  {projects.filter((p) => p.customerName === claimTarget.name && p.projectStatus === '跟单中').length} 个在跟项目
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">申请类型 *</label>
              <select
                value={claimReasonType}
                onChange={(e) =>
                  setClaimReasonType(e.target.value as CustomerClaimRequest['reasonType'])
                }
                className="oa-input"
              >
                <option value="已有关键人关系">已有关键人关系</option>
                <option value="原负责人长期未跟进">原负责人长期未跟进</option>
                <option value="客户主动指定对接">客户主动指定对接</option>
                <option value="区域/行业协同划分">区域/行业协同划分</option>
              </select>
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">关系与跟进说明 *</label>
              <textarea
                rows={3}
                value={claimDesc}
                onChange={(e) => setClaimDesc(e.target.value)}
                placeholder="说明您在该客户处的关系资源、近期项目机会或沟通进展..."
                className="oa-input"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* 客户交接弹窗（离职 / 调岗单个或批量移交） */}
      <Modal
        open={handoverOpen}
        onClose={() => setHandoverOpen(false)}
        title="客户交接（离职 / 调岗移交）"
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button type="button" onClick={() => setHandoverOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button type="button" onClick={submitHandover} className="oa-btn-brand text-xs">
              确认交接（{handoverTargetCustomers.length} 家客户）
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setHandoverMode('byOwner')}
              className={`rounded-xl border p-3 text-left transition ${
                handoverMode === 'byOwner'
                  ? 'border-[#2356D8] bg-[#EEF3FF]/60 ring-1 ring-[#2356D8]'
                  : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
              }`}
            >
              <div className="font-semibold text-slate-900">按原负责人一键全选</div>
              <div className="mt-0.5 text-[11px] text-slate-500">员工离职/调岗整批交接</div>
            </button>
            <button
              type="button"
              onClick={() => setHandoverMode('selected')}
              className={`rounded-xl border p-3 text-left transition ${
                handoverMode === 'selected'
                  ? 'border-[#2356D8] bg-[#EEF3FF]/60 ring-1 ring-[#2356D8]'
                  : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
              }`}
            >
              <div className="font-semibold text-slate-900">按列表勾选交接</div>
              <div className="mt-0.5 text-[11px] text-slate-500">已选 {selectedIds.length} 家客户</div>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {handoverMode === 'byOwner' && (
              <div>
                <label className="mb-1 block font-medium text-slate-600">移交人（原负责人）*</label>
                <select
                  value={handoverFromOwner}
                  onChange={(e) => setHandoverFromOwner(e.target.value)}
                  className="oa-input"
                >
                  {Array.from(new Set(customers.map((c) => c.salesOwner))).map((name) => {
                    const cnt = customers.filter((c) => c.salesOwner === name).length;
                    const res = isResignedOwner(name);
                    return (
                      <option key={name} value={name}>
                        {name}（{cnt} 家{res ? ' · 已离职' : ''}）
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <div className={handoverMode === 'selected' ? 'sm:col-span-2' : ''}>
              <label className="mb-1 block font-medium text-slate-600">接收销售 *</label>
              <select
                value={handoverToOwner}
                onChange={(e) => setHandoverToOwner(e.target.value)}
                className="oa-input"
              >
                {activeSalesEmployees.map((emp) => {
                  const cnt = customers.filter((c) => c.salesOwner === emp.name).length;
                  return (
                    <option key={emp.id} value={emp.name}>
                      {emp.name}（{emp.dept} · 现管 {cnt} 家）
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {isFeatureEnabled('hr.core') && handoverRecs.length > 0 && (
            <div className="rounded-xl border border-[#DCE3EE] bg-[#FAFBFD] p-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                <span>推荐接棒销售（按原厂资质契合度与现管户数负荷）</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {handoverRecs.map((rec) => {
                  const active = handoverToOwner === rec.name;
                  return (
                    <button
                      key={rec.empId}
                      type="button"
                      onClick={() => {
                        setHandoverToOwner(rec.name);
                        setHandoverRemark(rec.draftRemark);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-left text-[11px] ring-1 ring-inset transition ${
                        active
                          ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-[#2356D8]'
                          : 'bg-white text-slate-600 ring-[#E2E8F0] hover:border-[#2356D8] hover:text-[#2356D8]'
                      }`}
                    >
                      {rec.name} · {rec.reason}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block font-medium text-slate-600">交接场景</label>
            <select
              value={handoverReason}
              onChange={(e) =>
                setHandoverReason(e.target.value as CustomerTransferRecord['reasonType'])
              }
              className="oa-input"
            >
              <option value="员工离职交接">员工离职交接</option>
              <option value="调岗交接">调岗交接</option>
              <option value="主管统筹调整">主管统筹调整</option>
            </select>
          </div>

          {handoverTargetCustomers.length > 0 && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3">
              <div className="mb-1.5 text-[11px] font-semibold text-slate-700">
                待交接客户（{handoverTargetCustomers.length} 家）
              </div>
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {handoverTargetCustomers.map((c) => (
                  <span
                    key={c.id}
                    className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-[#DCE3EE]"
                  >
                    {c.shortName || c.name}
                    <span className="ml-1 text-slate-400">· {c.salesOwner}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2.5">
            <input
              type="checkbox"
              checked={handoverSyncProjects}
              onChange={(e) => setHandoverSyncProjects(e.target.checked)}
              className="rounded border-[#CBD5E1] text-[#2356D8]"
            />
            <span className="font-medium text-slate-700">
              同步移交名下跟单中商机项目（共 {handoverAffectedProjectsCount} 个）
            </span>
          </label>

          <div>
            <label className="mb-1 block font-medium text-slate-600">交接说明</label>
            <textarea
              rows={2}
              value={handoverRemark}
              onChange={(e) => setHandoverRemark(e.target.value)}
              placeholder="填写交接注意事项、客户关键人交代等..."
              className="oa-input"
            />
          </div>
        </div>
      </Modal>

      {/* 归属申请审批与交接记录抽屉 */}
      <Drawer
        open={recordsDrawerOpen}
        onClose={() => setRecordsDrawerOpen(false)}
        title="归属申请与客户交接记录"
        tone="brand"
        widthClass="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <SegmentedTabs
            layoutId="cus-archive-rec-tab"
            value={recordsTab}
            onChange={(v) => setRecordsTab(v as 'claims' | 'transfers')}
            options={[
              { value: 'claims', label: '归属划转申请', count: customerClaimRequests.length },
              { value: 'transfers', label: '客户交接台账', count: customerTransfers.length },
            ]}
          />

          {recordsTab === 'claims' && (
            <DrawerSection title="归属划转审批单" tone="brand" noPadding>
              <div className="divide-y divide-[#EDF2F7]">
                {customerClaimRequests.length === 0 ? (
                  <div className="py-10 text-center text-slate-400">暂无归属申请记录</div>
                ) : (
                  customerClaimRequests.map((req) => (
                    <div key={req.id} className="space-y-2 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <CodeChip value={req.code} copyable={false} />
                          <span className="font-semibold text-slate-900">{req.customerName}</span>
                        </div>
                        <StatusBadge
                          value={
                            req.status === '已同意'
                              ? '已完成'
                              : req.status === '已驳回'
                              ? '已驳回'
                              : '进行中'
                          }
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>
                          {req.currentOwner} → <strong className="text-[#1D46B8]">{req.applicant}</strong>
                        </span>
                        <span>· 审批人：{req.approver}</span>
                        <span>· {req.reasonType}</span>
                        <span className="tabular-nums">{req.createdAt}</span>
                      </div>
                      <div className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-slate-600">
                        {req.relationDesc}
                      </div>
                      {req.status === '待审批' && canApproveOrHandoverAll && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleCustomerClaim(req.id, '已驳回')}
                            className="inline-flex h-7 items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 text-[11px] font-semibold text-[#DC2626] hover:bg-rose-50"
                          >
                            <X className="h-3 w-3" />
                            驳回
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCustomerClaim(req.id, '已同意')}
                            className="inline-flex h-7 items-center gap-1 rounded-lg bg-[#0F8A5F] px-3 text-[11px] font-semibold text-white hover:bg-[#0B714D]"
                          >
                            <Check className="h-3 w-3" />
                            同意划转
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </DrawerSection>
          )}

          {recordsTab === 'transfers' && (
            <DrawerSection title="客户交接历史" tone="emerald" noPadding>
              <div className="divide-y divide-[#EDF2F7]">
                {customerTransfers.length === 0 ? (
                  <div className="py-10 text-center text-slate-400">暂无交接记录</div>
                ) : (
                  customerTransfers.map((tr) => (
                    <div key={tr.id} className="space-y-1.5 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{tr.customerName}</span>
                        <span className="rounded-full bg-[#EEF3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#1D46B8]">
                          {tr.reasonType}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>
                          {tr.fromOwner} → <strong className="text-[#0F8A5F]">{tr.toOwner}</strong>
                        </span>
                        {tr.syncedProjectCount > 0 && (
                          <span>· 同步交接 {tr.syncedProjectCount} 个在跟项目</span>
                        )}
                        <span>· 操作人：{tr.operator}</span>
                        <span className="tabular-nums">{tr.transferredAt}</span>
                      </div>
                      {tr.remark && <div className="text-[11px] text-slate-500">{tr.remark}</div>}
                    </div>
                  ))
                )}
              </div>
            </DrawerSection>
          )}
        </div>
      </Drawer>

      <CustomerFormDrawer open={createOpen} onClose={() => setCreateOpen(false)} />
      <Customer360Drawer
        customerId={activeCustomerId}
        onClose={() => setActiveCustomerId(null)}
        onOpenProject={(pid) => {
          setActiveCustomerId(null);
          navigate(`/application/sales/projectManage?open=${encodeURIComponent(pid)}`);
        }}
      />
    </PageShell>
  );
};
