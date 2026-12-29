import { useSearchParams } from 'react-router-dom';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Input, Select, Switch, Tooltip } from 'antd';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  ArrowRightLeft,
  Check,
  Clock,
  Eye,
  HeartPulse,
  History,
  Loader2,
  Lock,
  Plus,
  Send,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import {
  claimPublicSeaCustomer,
  computeCustomerHealth,
} from '@/services/api/portalRenewUpgrade.api';
import { useHRStore } from '@/store/HRStoreContext';
import { useOAStore } from '@/store/OAStoreContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useViewport } from '@/hooks/useViewport';
import { ORG_EMPLOYEES } from '@/mock/businessData';
import { listCustomerStaff, type CustomerStaff, type PublicSeaPolicy } from '@/services/api/customer.api';
import { recommendCustomerHandoverSuccessor } from '@/utils/hrAiEngine';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo } from '@/components/common/VendorLogo';
import { IronTriangleBadge, MspBadge } from '@/components/common/VisualBadges';
import { DuoPaperJetIcon } from '@/components/common/ArtisanIcons';
import { Drawer, DrawerSection } from '@/components/common/Drawer';
import { Modal } from '@/components/common/Modal';
import { CustomerFormDrawer } from '@/components/forms/CustomerFormDrawer';
import { Customer360Drawer } from '@/components/crm/Customer360Drawer';
import { SavedViewBar } from '@/components/ui/SavedViewBar';
import {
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
import { isRemoteApiMode } from '@/services/api/auth.api';
import { getAuthToken, request } from '@/services/http';
import {
  CLAIM_REQUESTS_UPDATED_EVENT,
  CUSTOMER_API_ENDPOINTS,
  customerApi,
  directoryItemToCustomerRecord,
  getCustomerCreditCode,
  maskCreditCode,
  type CustomerDirectoryScope,
  type RemoteCustomerRecord,
} from '@/services/api/customer.api';
import type { CustomerClaimRequest, CustomerRecord, CustomerTransferRecord } from '@/types/oa';

const CLAIM_REASON_OPTIONS: { value: CustomerClaimRequest['reasonType']; label: string }[] = [
  { value: '已有关键人关系', label: '已有关键人关系' },
  { value: '原负责人长期未跟进', label: '原负责人长期未跟进' },
  { value: '客户主动指定对接', label: '客户主动指定对接' },
  { value: '区域/行业协同划分', label: '区域/行业协同划分' },
];

const HANDOVER_REASON_OPTIONS: { value: CustomerTransferRecord['reasonType']; label: string }[] = [
  { value: '员工离职交接', label: '员工离职交接' },
  { value: '调岗交接', label: '调岗交接' },
  { value: '主管统筹调整', label: '主管统筹调整' },
];

type ArchiveClaim = Omit<CustomerClaimRequest, 'status'> & {
  status: CustomerClaimRequest['status'] | '已失效';
  canReview?: boolean;
};

type ArchiveScopeTab = CustomerDirectoryScope | 'publicSea';

export const CustomerArchivePage: React.FC = () => {
  const { user } = useOAStore();
  // 切换账号时一并清除申请、审批意见和未提交的交接选择。
  return <CustomerArchiveContent key={isRemoteApiMode() ? user?.id : 'demo'} />;
};

const CustomerArchiveContent: React.FC = () => {
  const navigate = useNavigate();
  const { isMobile } = useViewport();
  const {
    user,
    customers,
    projects,
    methodologyConfig,
    customerClaimRequests,
    customerTransfers: localTransfers,
    canViewRecord,
    requestCustomerClaim,
    handleCustomerClaim,
    handoverCustomers,
    isFeatureEnabled,
    pushToast,
  } = useOAStore();
  const { employees: hrEmployees } = useHRStore();

  const meName = user?.name || '';
  const canApproveOrHandoverAll = Boolean(
    user?.isAdmin ||
      user?.personaId === 'director' ||
      user?.role?.includes('主管') ||
      user?.role?.includes('总监')
  );

  const [scopeTab, setScopeTab] = useState<ArchiveScopeTab>('all');
  const [claimingCustomerId, setClaimingCustomerId] = useState<string | null>(null);
  const [deptFilter, setDeptFilter] = useState<string>('全部部门');
  const [ownerFilter, setOwnerFilter] = useState<string>('全部负责人');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [keyword, setKeyword] = useState(searchParams.get('q') || '');
  useEffect(() => {
    const query = searchParams.get('q');
    if (query !== null) setKeyword(query);
  }, [searchParams]);
  const debouncedKeyword = useDebouncedValue(keyword, 220);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const archiveAdvFilterCount =
    (deptFilter !== '全部部门' ? 1 : 0) + (ownerFilter !== '全部负责人' ? 1 : 0);

  // 真实远端客户目录与当前账号权限内客户集（remote 模式下 100% 消费后端真实库数据）
  const [remoteDirectoryBase, setRemoteDirectoryBase] = useState<RemoteCustomerRecord[] | null>(
    null
  );
  const [remoteFilteredRows, setRemoteFilteredRows] = useState<RemoteCustomerRecord[] | null>(null);
  const [remoteScopedIds, setRemoteScopedIds] = useState<Set<string> | null>(null);
  const [directoryLoading, setDirectoryLoading] = useState<boolean>(isRemoteApiMode());
  const [reloadSeq, setReloadSeq] = useState(0);

  const [createOpen, setCreateOpen] = useState(false);
  const [activeCustomerId, setActiveCustomerId] = useState<string | null>(null);

  // 归属划转申请弹窗
  const [claimTarget, setClaimTarget] = useState<CustomerRecord | null>(null);
  const [claimReasonType, setClaimReasonType] =
    useState<CustomerClaimRequest['reasonType']>('已有关键人关系');
  const [claimDesc, setClaimDesc] = useState('');
  const [claimSubmitting, setClaimSubmitting] = useState(false);

  // 客户交接工作台弹窗（离职 / 调岗批量交接；非管理员严格锁定当前登录人本人）
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [handoverMode, setHandoverMode] = useState<'selected' | 'byOwner'>('selected');
  const [handoverFromOwner, setHandoverFromOwner] = useState(meName);
  const [handoverCustomerIds, setHandoverCustomerIds] = useState<string[]>([]);
  const [handoverToOwner, setHandoverToOwner] = useState('');
  const [handoverReason, setHandoverReason] =
    useState<CustomerTransferRecord['reasonType']>('调岗交接');
  const [handoverSyncProjects, setHandoverSyncProjects] = useState(true);
  const [handoverRemark, setHandoverRemark] = useState('');
  const [handoverSubmitting, setHandoverSubmitting] = useState(false);

  // 申请与交接历史抽屉
  const [recordsDrawerOpen, setRecordsDrawerOpen] = useState(false);
  const [recordsTab, setRecordsTab] = useState<'claims' | 'transfers'>('claims');
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [reviewingClaimId, setReviewingClaimId] = useState<string | null>(null);
  const remote = isRemoteApiMode();
  const [staff, setStaff] = useState<CustomerStaff[]>([]);
  const [history, setHistory] = useState<typeof localTransfers>([]);
  const customerTransfers = remote ? history : localTransfers;
  useEffect(() => {
    if (!remote || !user?.id) return;
    const controller = new AbortController();
    const { signal } = controller;
    listCustomerStaff(signal).then(setStaff).catch(() => {
      if (!signal.aborted) {
        setStaff([]);
        pushToast('人员名单加载失败', 'warning');
      }
    });
    request<typeof localTransfers>('/customers/transfers', { signal })
      .then(({ data }) => { if (!signal.aborted) setHistory(data); })
      .catch(() => {
        if (!signal.aborted) {
          setHistory([]);
          pushToast('交接记录加载失败', 'warning');
        }
      });
    return () => controller.abort();
  }, [remote, user?.id, reloadSeq, recordsDrawerOpen]);

  const [remoteClaimRequests, setRemoteClaimRequests] = useState<ArchiveClaim[]>([]);
  const session = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    if (!remote || !user?.id) return;
    const controller = new AbortController();
    session.current = controller;
    const token = getAuthToken();
    const checkSession = () => {
      if (getAuthToken() === token) return;
      controller.abort();
      setRemoteClaimRequests([]);
      setRemoteDirectoryBase(null);
      setRemoteFilteredRows(null);
      setRemoteScopedIds(null);
      setHistory([]);
      setActiveCustomerId(null);
      setReviewComments({});
      setRecordsDrawerOpen(false);
    };
    window.addEventListener('storage', checkSession);
    return () => {
      controller.abort();
      window.removeEventListener('storage', checkSession);
    };
  }, [remote, user?.id]);

  useEffect(() => {
    const account = session.current;
    if (!remote || !user?.id || !account || account.signal.aborted) return;
    let current: AbortController | undefined;
    const syncClaims = () => {
      if (account.signal.aborted) return;
      current?.abort();
      current = new AbortController();
      const { signal } = current;
      void request<ArchiveClaim[]>(CUSTOMER_API_ENDPOINTS.claimRequests, { signal })
        .then(({ data }) => {
          if (signal.aborted || account.signal.aborted) return;
          setRemoteClaimRequests(Array.isArray(data) ? data : []);
        })
        .catch(() => {
          if (signal.aborted || account.signal.aborted) return;
          setRemoteClaimRequests([]);
          pushToast('加载划转申请失败', 'warning');
        });
    };
    syncClaims();
    window.addEventListener(CLAIM_REQUESTS_UPDATED_EVENT, syncClaims);
    return () => {
      current?.abort();
      window.removeEventListener(CLAIM_REQUESTS_UPDATED_EVENT, syncClaims);
    };
  }, [remote, user?.id, reloadSeq, recordsDrawerOpen, pushToast]);

  const effectiveClaimRequests: ArchiveClaim[] = remote ? remoteClaimRequests : customerClaimRequests;
  const canReviewClaim = (claim: ArchiveClaim) =>
    claim.status === '待审批' && (remote ? claim.canReview === true : canApproveOrHandoverAll);

  // 非管理员切换账号时同步锁定原负责人为本人
  useEffect(() => {
    if (!canApproveOrHandoverAll) {
      setHandoverFromOwner(meName);
    }
  }, [meName, canApproveOrHandoverAll]);

  // remote 模式下先加载全司真实目录基线 + 当前账号权限内完整档案（用于精准统计、下拉选项与 360° 权限对齐）
  useEffect(() => {
    const controller = new AbortController();
    if (remote) setDirectoryLoading(true);
    void Promise.all([
      customerApi.searchCustomerDirectory(
        { currentUserName: meName },
        {
          fallbackCustomers: customers,
          canViewRecord,
          signal: controller.signal,
        }
      ),
      customerApi.listScopedCustomers(
        { period: 'all' },
        {
          fallbackCustomers: customers,
          signal: controller.signal,
        }
      ),
    ])
      .then(([dirRes, scopedRes]) => {
        if (controller.signal.aborted) return;
        if (dirRes.source === 'remote') {
          const scopedMap = new Map<string, RemoteCustomerRecord>();
          if (scopedRes.source === 'remote') {
            scopedRes.data.items.forEach((item) => scopedMap.set(item.id, item));
          }
          const mergedBase = dirRes.data.items.map((dirItem) => {
            const full = scopedMap.get(dirItem.id);
            const fromDir = directoryItemToCustomerRecord(dirItem);
            return full
              ? {
                  ...fromDir,
                  ...full,
                  salesDept: full.salesDept || fromDir.salesDept,
                  canRequestTransfer: dirItem.canRequestTransfer,
                }
              : fromDir;
          });
          setRemoteDirectoryBase(mergedBase);
          setRemoteScopedIds(
            scopedRes.source === 'remote' ? new Set(scopedMap.keys()) : null
          );
        } else {
          if (remote) pushToast('客户目录加载失败', 'warning');
          setRemoteDirectoryBase(null);
          setRemoteScopedIds(null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setDirectoryLoading(false);
      });
    return () => controller.abort();
  }, [user?.id, meName, reloadSeq, canViewRecord]);

  const [policies, setPolicies] = useState<PublicSeaPolicy[] | null>(null);
  const [policyBusy, setPolicyBusy] = useState(false);
  const editPolicies = async (changes?: PublicSeaPolicy[]) => {
    if (policyBusy) return;
    setPolicyBusy(true);
    try {
      const rows = await customerApi.publicSeaPolicies(changes);
      if (changes) {
        setPolicies(null);
        setReloadSeq(n => n + 1);
        pushToast('公海回收规则已保存', 'success');
      } else setPolicies(rows);
    } catch (e) {
      pushToast(e instanceof Error ? e.message : '回收规则操作失败', 'error');
    } finally { setPolicyBusy(false); }
  };
  const policyAction = remote && user?.isAdmin && scopeTab === 'publicSea' && (
    <button
      type="button"
      className="oa-btn-ghost h-8 shrink-0 px-2.5 text-xs active:scale-[0.98]"
      disabled={policyBusy}
      onClick={() => void editPolicies()}
    >
      {policyBusy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2356D8]" />
      ) : (
        <SlidersHorizontal className="h-3.5 w-3.5 text-[#2356D8]" />
      )}
      <span>回收规则</span>
    </button>
  );
  const [seaRows, setSeaRows] = useState<RemoteCustomerRecord[]>([]);
  useEffect(() => {
    if (!remote) return;
    const controller = new AbortController();
    void customerApi.listPublicSea(controller.signal).then(rows => {
      if (!controller.signal.aborted) setSeaRows(rows);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setSeaRows([]);
        pushToast('公海客户读取失败', 'warning');
      }
    });
    return () => controller.abort();
  }, [remote, reloadSeq]);
  const seaIds = useMemo(() => new Set(seaRows.map(row => row.id)), [seaRows]);

  // remote 模式下按筛选条件实时调用 GET /api/v1/customers/directory
  useEffect(() => {
    const controller = new AbortController();
    if (scopeTab === 'publicSea') {
      setRemoteFilteredRows(null);
      return;
    }
    setRemoteFilteredRows(null);
    void customerApi
      .searchCustomerDirectory(
        {
          scope: scopeTab,
          dept: deptFilter,
          owner: ownerFilter,
          keyword: debouncedKeyword,
          currentUserName: meName,
        },
        {
          fallbackCustomers: customers,
          canViewRecord,
          signal: controller.signal,
        }
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.source === 'remote') {
          const baseMap = new Map<string, RemoteCustomerRecord>();
          (remoteDirectoryBase || []).forEach((item) => baseMap.set(item.id, item));
          const merged = res.data.items.map((dirItem) => {
            const existing = baseMap.get(dirItem.id);
            const fromDir = directoryItemToCustomerRecord(dirItem);
            return existing ? { ...fromDir, ...existing } : fromDir;
          });
          setRemoteFilteredRows(merged);
        } else {
          setRemoteFilteredRows(null);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [
    scopeTab,
    deptFilter,
    ownerFilter,
    debouncedKeyword,
    meName,
    reloadSeq,
    remoteDirectoryBase,
    canViewRecord,
  ]);

  const archiveCustomers: RemoteCustomerRecord[] = remoteDirectoryBase ?? (remote ? [] : customers);

  const empMap = useMemo(() => {
    const map = new Map<string, (typeof ORG_EMPLOYEES)[number]>();
    if (!remote) ORG_EMPLOYEES.forEach((e) => map.set(e.name, e));
    return map;
  }, []);

  const getCustomerDept = (c: RemoteCustomerRecord) =>
    c.salesDept || empMap.get(c.salesOwner)?.dept || '—';

  const isResignedOwner = (ownerName: string) =>
    !ownerName || ownerName === '未分配' || (remote
      ? archiveCustomers.some(c => c.salesOwner === ownerName && c.ownerResigned)
      : empMap.get(ownerName)?.status === '已离职');
  const isDormant = (c: RemoteCustomerRecord) => remote ? c.ownerResigned === true :
    (c.unfollowedDays ?? 0) >= 30 ||
    c.followStatus === '低活跃' ||
    c.followStatus === '待跟进' ||
    isResignedOwner(c.salesOwner);

  const isPublicSeaCustomer = (c: RemoteCustomerRecord) =>
    remote ? seaIds.has(c.id) : !c.salesOwner ||
    c.salesOwner === '未分配' ||
    c.salesOwner === '公海' ||
    isResignedOwner(c.salesOwner) ||
    (c.unfollowedDays ?? 0) >= 45 ||
    c.lifecycleStatus === '沉默' ||
    c.lifecycleStatus === '流失';

  const canViewArchiveCustomer = (c: RemoteCustomerRecord): boolean => {
    if (remote) return remoteScopedIds?.has(c.id) ?? false;
    if (user?.isAdmin) return true;
    return canViewRecord(c);
  };

  const deptSelectOptions = useMemo(() => {
    const counts = new Map<string, number>();
    archiveCustomers.forEach((c) => {
      const d = getCustomerDept(c);
      if (d) counts.set(d, (counts.get(d) || 0) + 1);
    });
    return [
      { value: '全部部门', label: '全部部门', count: archiveCustomers.length },
      ...Array.from(counts.entries()).map(([dept, count]) => ({
        value: dept,
        label: dept.replace(/（.*?）/, ''),
        count,
      })),
    ];
  }, [archiveCustomers, empMap]);

  const ownerSelectOptions = useMemo(() => {
    const counts = new Map<string, number>();
    archiveCustomers.forEach((c) => {
      if (!c.salesOwner) return;
      if (deptFilter !== '全部部门' && getCustomerDept(c) !== deptFilter) return;
      counts.set(c.salesOwner, (counts.get(c.salesOwner) || 0) + 1);
    });
    return [
      {
        value: '全部负责人',
        label: '全部负责人',
        count: Array.from(counts.values()).reduce((s, n) => s + n, 0),
      },
      ...Array.from(counts.entries()).map(([name, count]) => ({
        value: name,
        label: name,
        count,
        resigned: isResignedOwner(name),
      })),
    ];
  }, [archiveCustomers, deptFilter, empMap]);

  const activeSalesEmployees = useMemo(
    () =>
      remote ? staff.filter(e => e.sales) : ORG_EMPLOYEES.filter(
        (e) =>
          e.status === '在职' &&
          (e.dept.includes('销售') || e.dept.includes('总经办') || e.role.includes('销售'))
      ),
    [staff, remote]
  );

  const owned = (c: RemoteCustomerRecord) => remote ? c.ownerId === user?.id : c.salesOwner === meName;
  const stats = useMemo(() => {
    const mine = archiveCustomers.filter((c) => owned(c)).length;
    const others = archiveCustomers.filter((c) => !owned(c)).length;
    const needHandover = archiveCustomers.filter((c) => isDormant(c)).length;
    const publicSea = remote ? seaRows.length : archiveCustomers.filter((c) => isPublicSeaCustomer(c)).length;
    const pendingClaims = effectiveClaimRequests.filter((r) => r.status === '待审批').length;
    return { total: archiveCustomers.length, mine, others, needHandover, publicSea, pendingClaims };
  }, [archiveCustomers, meName, effectiveClaimRequests, empMap, seaRows]);

  const filtered = useMemo(() => {
    if (remote && scopeTab === 'publicSea') {
      const query = keyword.trim().toLowerCase();
      return seaRows.filter(c => `${c.name} ${c.code} ${c.industry1}`.toLowerCase().includes(query));
    }
    const kw = keyword.trim().toLowerCase();
    const localFiltered = archiveCustomers.filter((c) => {
      if (scopeTab === 'mine' && !owned(c)) return false;
      if (scopeTab === 'others' && owned(c)) return false;
      if (scopeTab === 'pendingHandover' && !isDormant(c)) return false;
      if (scopeTab === 'publicSea' && !isPublicSeaCustomer(c)) return false;

      if (deptFilter !== '全部部门' && getCustomerDept(c) !== deptFilter) return false;
      if (ownerFilter !== '全部负责人' && c.salesOwner !== ownerFilter) return false;
      if (kw) {
        const credit = getCustomerCreditCode(c).toLowerCase();
        const hit =
          c.name.toLowerCase().includes(kw) ||
          (c.shortName || '').toLowerCase().includes(kw) ||
          (c.code || '').toLowerCase().includes(kw) ||
          c.salesOwner.toLowerCase().includes(kw) ||
          credit.includes(kw);
        if (!hit) return false;
      }
      return true;
    });

    if (remoteFilteredRows !== null) {
      if (scopeTab === 'publicSea') {
        return remoteFilteredRows.filter((c) => isPublicSeaCustomer(c));
      }
      // 若用户输入尚在防抖中或按负责人/沉默态筛选，确保结果与真实库实时一致
      if (keyword.trim() !== debouncedKeyword.trim()) {
        return localFiltered;
      }
      if (scopeTab === 'pendingHandover' && remoteFilteredRows.length === 0 && localFiltered.length > 0) {
        return localFiltered;
      }
      if (kw && remoteFilteredRows.length === 0 && localFiltered.length > 0) {
        return localFiltered;
      }
      return remoteFilteredRows;
    }
    return localFiltered;
  }, [
    archiveCustomers,
    remoteFilteredRows,
    seaRows,
    scopeTab,
    meName,
    deptFilter,
    ownerFilter,
    keyword,
    debouncedKeyword,
    empMap,
  ]);

  // 可交接的客户集合：管理员/主管可交接全部（含离职员工名下）；普通销售严格限定本人名下客户
  const handoverEligibleCustomers = useMemo(
    () =>
      archiveCustomers.filter(c => (canApproveOrHandoverAll || owned(c)) && (!remote || canViewArchiveCustomer(c))),
    [archiveCustomers, meName, canApproveOrHandoverAll, remoteScopedIds]
  );

  const eligibleIds = useMemo(() => new Set(handoverEligibleCustomers.map((c) => c.id)), [handoverEligibleCustomers]);
  const selectableIds = useMemo(
    () => scopeTab === 'publicSea' ? [] : filtered.filter((c) => eligibleIds.has(c.id)).map((c) => c.id),
    [scopeTab, filtered, eligibleIds]
  );
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const checkedIds = selectableIds.filter((id) => selected.has(id));
  useEffect(() => {
    const visible = new Set(selectableIds);
    setSelectedIds((ids) => ids.every((id) => visible.has(id)) ? ids : ids.filter((id) => visible.has(id)));
  }, [selectableIds]);

  const selectCustomer = (c: RemoteCustomerRecord) => eligibleIds.has(c.id) && scopeTab !== 'publicSea' ? (
    <label
      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-[#EEF3FF]"
      onClick={(event) => event.stopPropagation()}
    >
      <input
        type="checkbox"
        aria-label={`选择交接${c.name}`}
        checked={selected.has(c.id)}
        className="h-4 w-4 cursor-pointer"
        onChange={(event) => {
          const checked = event.target.checked;
          setSelectedIds((ids) => checked ? [...ids, c.id] : ids.filter((id) => id !== c.id));
        }}
      />
    </label>
  ) : null;

  const openClaimModal = (c: CustomerRecord) => {
    setClaimTarget(c);
    setClaimReasonType(isResignedOwner(c.salesOwner) ? '原负责人长期未跟进' : '已有关键人关系');
    setClaimDesc('');
  };

  const handleOneClickPublicSeaClaim = async (c: RemoteCustomerRecord) => {
    if (claimingCustomerId) return;
    if (!meName) {
      pushToast('未获取到当前登录人信息', 'warning');
      return;
    }
    setClaimingCustomerId(c.id);
    try {
      const res = await claimPublicSeaCustomer(c.id, meName);
      if (!remote) {
        handoverCustomers({
          customerIds: [c.id],
          fromOwner: c.salesOwner || '公海',
          toOwner: meName,
          reasonType: '主管统筹调整',
          syncActiveProjects: true,
          remark: '公海客户池一键认领',
        });
      }
      pushToast(
        res.message || `已认领「${c.shortName || c.name}」至本人名下`,
        'success'
      );
      setReloadSeq((n) => n + 1);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : '认领失败，请稍后重试', 'warning');
    } finally {
      setClaimingCustomerId(null);
    }
  };

  const openHandoverForSingle = (c: CustomerRecord) => {
    // 越权防线：非管理员不可直接交接他人名下客户，引导走划转申请
    if (!canApproveOrHandoverAll && !owned(c)) {
      openClaimModal(c);
      return;
    }
    setSelectedIds([c.id]);
    setHandoverMode('selected');
    setHandoverCustomerIds([c.id]);
    const fromOwner = canApproveOrHandoverAll ? c.salesOwner : meName;
    setHandoverFromOwner(fromOwner);
    setHandoverReason(
      canApproveOrHandoverAll && isResignedOwner(c.salesOwner) ? '员工离职交接' : '调岗交接'
    );
    const defaultReceiver =
      activeSalesEmployees.find((e) => e.name !== fromOwner)?.name || '';
    setHandoverToOwner(remote ? '' : defaultReceiver);
    setHandoverRemark('');
    setHandoverOpen(true);
  };

  const openBatchHandover = () => {
    const eligibleSelected = checkedIds;
    if (eligibleSelected.length > 0) {
      setHandoverMode('selected');
      setHandoverCustomerIds(eligibleSelected);
      const first = archiveCustomers.find((c) => c.id === eligibleSelected[0]);
      const fromOwner = canApproveOrHandoverAll ? first?.salesOwner || meName : meName;
      setHandoverFromOwner(fromOwner);
      const defaultReceiver =
        activeSalesEmployees.find((e) => e.name !== fromOwner)?.name || '';
      setHandoverToOwner(remote ? '' : defaultReceiver);
      setHandoverReason(
        canApproveOrHandoverAll && isResignedOwner(fromOwner) ? '员工离职交接' : '调岗交接'
      );
    } else {
      setHandoverMode('byOwner');
      const resignedOwner = canApproveOrHandoverAll
        ? archiveCustomers.find((c) => isResignedOwner(c.salesOwner))?.salesOwner
        : undefined;
      const fromOwner = canApproveOrHandoverAll ? resignedOwner || meName : meName;
      setHandoverFromOwner(fromOwner);
      setHandoverCustomerIds(
        handoverEligibleCustomers.filter((c) => c.salesOwner === fromOwner).map((c) => c.id)
      );
      const defaultReceiver =
        activeSalesEmployees.find((e) => e.name !== fromOwner)?.name || '';
      setHandoverToOwner(remote ? '' : defaultReceiver);
      setHandoverReason(
        canApproveOrHandoverAll && isResignedOwner(fromOwner) ? '员工离职交接' : '调岗交接'
      );
    }
    setHandoverRemark('');
    setHandoverOpen(true);
  };

  const handoverTargetCustomers = useMemo(() => {
    const effectiveFrom = canApproveOrHandoverAll ? handoverFromOwner : meName;
    if (handoverMode === 'byOwner') {
      return handoverEligibleCustomers.filter((c) => c.salesOwner === effectiveFrom);
    }
    const idSet = new Set(handoverCustomerIds);
    return handoverEligibleCustomers.filter((c) => idSet.has(c.id));
  }, [
    handoverMode,
    handoverFromOwner,
    handoverCustomerIds,
    handoverEligibleCustomers,
    canApproveOrHandoverAll,
    meName,
  ]);

  const handoverAffectedProjectsCount = useMemo(() => {
    if (remote) return handoverTargetCustomers.reduce((n, c) => n + (c.transferableCount || 0), 0);
    const names = new Set(handoverTargetCustomers.map((c) => c.name));
    return projects.filter((p) => names.has(p.customerName) && p.projectStatus === '跟单中').length;
  }, [handoverTargetCustomers, projects]);

  const handoverRecs = useMemo(() => {
    const effectiveFrom = canApproveOrHandoverAll ? handoverFromOwner : meName;
    if (remote) return [];
    return recommendCustomerHandoverSuccessor({
      fromOwner: effectiveFrom,
      targetCustomers: handoverTargetCustomers,
      allCustomers: archiveCustomers,
      projects,
      employees: hrEmployees,
    });
  }, [
    canApproveOrHandoverAll,
    handoverFromOwner,
    meName,
    handoverTargetCustomers,
    archiveCustomers,
    projects,
    hrEmployees,
    activeSalesEmployees,
  ]);

  useEffect(() => {
    if (handoverOpen && handoverRecs.length > 0) {
      setHandoverToOwner(handoverRecs[0].name);
    }
  }, [handoverOpen]);

  const handoverFromOptions = useMemo(() => {
    const names = canApproveOrHandoverAll
      ? Array.from(new Set(handoverEligibleCustomers.map((c) => c.salesOwner)))
      : [meName];
    return names.map((name) => {
      const cnt = handoverEligibleCustomers.filter((c) => c.salesOwner === name).length;
      const emp = empMap.get(name);
      return {
        value: name,
        label: name,
        count: cnt,
        dept: (emp?.dept || archiveCustomers.find(c => c.salesOwner === name)?.salesDept || '').replace(/（.*?）/, ''),
        resigned: isResignedOwner(name),
      };
    });
  }, [handoverEligibleCustomers, canApproveOrHandoverAll, meName, empMap]);

  const handoverToOptions = useMemo(
    () =>
      activeSalesEmployees.map((emp) => {
        const cnt = archiveCustomers.filter((c) => c.salesOwner === emp.name).length;
        const effectiveFrom = canApproveOrHandoverAll ? handoverFromOwner : meName;
        return {
          value: emp.name,
          label: emp.name,
          count: cnt,
          dept: emp.dept.replace(/（.*?）/, ''),
          disabled: emp.name === effectiveFrom,
        };
      }),
    [activeSalesEmployees, archiveCustomers, canApproveOrHandoverAll, handoverFromOwner, meName]
  );

  const handoverCustomerOptions = useMemo(
    () =>
      handoverEligibleCustomers.map((c) => ({
        value: c.id,
        label: c.shortName ? `${c.name}（${c.shortName}）` : c.name,
        owner: c.salesOwner,
        resigned: isResignedOwner(c.salesOwner),
      })),
    [handoverEligibleCustomers, empMap]
  );

  const activeCustomer = useMemo(
    () => archiveCustomers.find((c) => c.id === activeCustomerId) || null,
    [archiveCustomers, activeCustomerId]
  );

  const submitClaim = async () => {
    if (!claimTarget) return;
    if (!claimDesc.trim()) {
      pushToast('请填写客户关系或跟进计划', 'warning');
      return;
    }
    const signal = session.current?.signal;
    if (remote && (!signal || signal.aborted)) return;
    setClaimSubmitting(true);
    try {
      const payload = {
        customerId: claimTarget.id,
        reasonType: claimReasonType,
        relationDesc: claimDesc.trim(),
      };
      if (remote) {
        const { data } = await request<{ id: string }>(CUSTOMER_API_ENDPOINTS.claimRequests, {
          method: 'POST',
          signal,
          body: JSON.stringify({ ...payload, requestType: 'transfer' }),
        });
        if (signal?.aborted) return;
        if (!data?.id) throw new Error('缺少申请编号');
        pushToast(`已提交「${claimTarget.shortName || claimTarget.name}」归属划转申请`, 'success');
      } else {
        requestCustomerClaim(payload);
      }
      setClaimTarget(null);
      setClaimDesc('');
      setReloadSeq((n) => n + 1);
    } catch {
      if (!signal?.aborted) pushToast('划转申请提交失败，请检查是否已提交', 'warning');
    } finally {
      setClaimSubmitting(false);
    }
  };

  const submitHandover = async () => {
    if (handoverTargetCustomers.length === 0) {
      pushToast('请至少选择 1 家待交接客户', 'warning');
      return;
    }
    if (!handoverToOwner.trim()) {
      pushToast('请选择接收销售', 'warning');
      return;
    }
    const effectiveFrom = canApproveOrHandoverAll ? handoverFromOwner : meName;
    if (!canApproveOrHandoverAll && handoverTargetCustomers.some((c) => !owned(c))) {
      pushToast('仅可交接本人名下客户', 'warning');
      return;
    }
    const targetIds = handoverTargetCustomers.map((c) => c.id);
    const signal = session.current?.signal;
    if (remote && (!signal || signal.aborted)) return;
    setHandoverSubmitting(true);
    try {
      const payload = {
        customerIds: targetIds,
        fromOwner: handoverMode === 'selected' && canApproveOrHandoverAll ? '' : effectiveFrom,
        toOwnerId: remote && staff.filter(e => e.name === handoverToOwner).length === 1 ? staff.find(e => e.name === handoverToOwner)?.id : undefined,
        toOwner: handoverToOwner,
        reasonType: handoverReason,
        syncActiveProjects: handoverSyncProjects,
        remark: handoverRemark.trim(),
      };
      if (remote) {
        const result = await customerApi.transferCustomers(payload);
        if (signal?.aborted) return;
        if (result.source !== 'remote' || result.data.transferredCount !== targetIds.length) {
          pushToast(result.fallbackReason || '交接未完成，请刷新后核对', 'warning');
          return;
        }
        pushToast(`已交接 ${result.data.transferredCount} 家客户至「${result.data.toOwner}」`, 'success');
      } else {
        handoverCustomers(payload);
      }
      setSelectedIds([]);
      setHandoverOpen(false);
      setReloadSeq((n) => n + 1);
    } catch {
      if (!signal?.aborted) pushToast('交接失败，请刷新后核对', 'warning');
    } finally {
      setHandoverSubmitting(false);
    }
  };

  const handleReviewClaim = async (req: ArchiveClaim, decision: '已同意' | '已驳回') => {
    const signal = session.current?.signal;
    if (reviewingClaimId || !canReviewClaim(req) || (remote && (!signal || signal.aborted))) return;
    const comment = reviewComments[req.id] || '';
    setReviewingClaimId(req.id);
    try {
      if (remote) {
        const { data } = await request<{ id: string; status: string }>(
          CUSTOMER_API_ENDPOINTS.reviewClaimRequest(req.id),
          {
            method: 'POST',
            signal,
            body: JSON.stringify({
              action: decision === '已同意' ? 'approve' : 'reject',
              comment: comment.trim(),
            }),
          }
        );
        if (signal?.aborted) return;
        if (data?.id !== req.id || data.status !== decision) throw new Error('审批结果不一致');
        pushToast(
          decision === '已同意'
            ? `已同意「${req.customerName}」划转至 ${req.applicant}`
            : `已驳回「${req.customerName}」归属划转申请`,
          decision === '已同意' ? 'success' : 'info'
        );
      } else {
        handleCustomerClaim(req.id, decision);
      }
      setReviewComments((prev) => {
        const next = { ...prev };
        delete next[req.id];
        return next;
      });
      setReloadSeq((n) => n + 1);
    } catch {
      if (signal?.aborted) return;
      pushToast('审批失败，请核对权限与申请状态', 'warning');
      setReloadSeq((n) => n + 1);
    } finally {
      setReviewingClaimId(null);
    }
  };

  const pendingClaimMap = useMemo(() => {
    const map = new Map<string, ArchiveClaim>();
    effectiveClaimRequests
      .filter((r) => r.status === '待审批')
      .forEach((r) => map.set(r.customerId, r));
    return map;
  }, [effectiveClaimRequests]);

  const tierDisplay = (t: CustomerRecord['tier']) => methodologyConfig.tierLabels?.[t] || t;

  return (
    <PageShell className="[&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-[#2356D8]">
      {/* 顶部指标带（手机紧凑 2 列，平板与桌面 4 列一行） */}
      <MetricBand
        cols={4}
        className="!px-3 sm:!px-4 lg:!px-6 [&>div>div]:!grid-cols-2 md:[&>div>div]:!grid-cols-4 [&>div>div>*]:min-w-0 max-md:[&>div>div>div]:!px-3 max-md:[&>div>div>div]:!py-2.5 md:max-lg:[&>div>div>div]:!px-3 md:max-lg:[&>div>div>div]:!py-2.5"
      >
        <MetricTile
          label="全司客户库"
          value={stats.total}
          unit="家"
          subLabel={`我负责 ${stats.mine} 家 · 他人 ${stats.others} 家`}
          icon={<Users className="h-3.5 w-3.5" />}
          tone="brand"
          onClick={() => setScopeTab('all')}
        />
        <MetricTile
          label="我负责"
          value={stats.mine}
          unit="家"
          subLabel={`他人负责 ${stats.others} 家`}
          icon={<UserCheck className="h-3.5 w-3.5" />}
          tone="emerald"
          active={scopeTab === 'mine'}
          onClick={() => setScopeTab((prev) => (prev === 'mine' ? 'all' : 'mine'))}
        />
        <MetricTile
          label="待交接"
          value={stats.needHandover}
          unit="家"
          subLabel={stats.needHandover > 0 ? '待确认分配' : '无待交接客户'}
          icon={<UserMinus className="h-3.5 w-3.5" />}
          tone="amber"
          highlight={stats.needHandover > 0}
          active={scopeTab === 'pendingHandover'}
          onClick={() =>
            setScopeTab((prev) => (prev === 'pendingHandover' ? 'all' : 'pendingHandover'))
          }
        />
        <MetricTile
          label="待审划转"
          value={stats.pendingClaims}
          unit="笔"
          subLabel={`交接记录 ${customerTransfers.length} 次`}
          icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
          tone="brand"
          active={recordsDrawerOpen}
          onClick={() => {
            setRecordsTab(stats.pendingClaims > 0 ? 'claims' : 'transfers');
            setRecordsDrawerOpen(true);
          }}
        />
      </MetricBand>

      {/* 筛选与主操作工具条（手机端黄金双行 + 可折叠部门/销售筛选，桌面单行） */}
      <FilterToolbar className="flex flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-1.5 xl:flex-nowrap">
        {/* 手机端第一行：搜索 + 筛选 + 申请记录 + 新增 */}
        <div className="flex items-center gap-1.5 md:hidden">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜企业名 / 信用代码 / 归属人"
            widthClass="w-full"
            className="min-w-0 flex-1 [&_input]:!h-9"
          />
          {scopeTab === 'publicSea' ? policyAction : (
          <button
            type="button"
            onClick={() => setMobileFilterOpen((v) => !v)}
            aria-label="筛选部门与负责人"
            aria-expanded={mobileFilterOpen}
            className={`relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition ${
              mobileFilterOpen || archiveAdvFilterCount > 0
                ? 'border-[#93B4FD] bg-[#EEF3FF] text-[#1D46B8]'
                : 'border-[#D2DCE9] bg-white text-slate-600'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {archiveAdvFilterCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#2356D8] px-1 text-[9.5px] font-bold tabular-nums text-white">
                {archiveAdvFilterCount}
              </span>
            )}
          </button>
          )}
          <button
            type="button"
            onClick={() => {
              setRecordsTab(stats.pendingClaims > 0 ? 'claims' : 'transfers');
              setRecordsDrawerOpen(true);
            }}
            aria-label="申请与交接记录"
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D2DCE9] bg-white text-slate-600 transition active:bg-[#F3F6FA]"
          >
            <History className="h-4 w-4" />
            {stats.pendingClaims > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9.5px] font-bold tabular-nums text-white">
                {stats.pendingClaims}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateOpen(true);
              void customerApi
                .searchCustomerDirectory(
                  { currentUserName: meName },
                  { fallbackCustomers: customers, canViewRecord }
                )
                .catch(() => {});
            }}
            className="oa-btn-brand h-9 shrink-0 px-3 text-xs whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新增</span>
          </button>
        </div>

        {/* 手机端第二行：归属范围等宽铺满 */}
        <div className="flex overflow-x-auto no-scrollbar md:hidden">
          <SegmentedTabs
            layoutId="cus-archive-scope-m"
            value={scopeTab}
            onChange={(v) => setScopeTab(v as ArchiveScopeTab)}
            className="w-max min-w-full justify-between !flex-nowrap [&>button]:flex-1 [&>button]:!px-1.5"
            options={[
              { value: 'all', label: '全公司', count: stats.total },
              { value: 'mine', label: '我负责', count: stats.mine },
              { value: 'others', label: '他人', count: stats.others },
              { value: 'pendingHandover', label: '待交接', count: stats.needHandover },
              { value: 'publicSea', label: '公海池', count: stats.publicSea },
            ]}
          />
        </div>

        {/* 手机端折叠部门与负责人筛选面板 */}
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
                <div className="grid grid-cols-2 gap-2">
                  <Select
                    size="small"
                    showSearch
                    optionFilterProp="label"
                    aria-label="筛选部门" popupMatchSelectWidth={208} notFoundContent="未找到部门"
                    value={deptFilter}
                    onChange={(val) => {
                      setDeptFilter(val || '全部部门');
                      setOwnerFilter('全部负责人');
                    }}
                    className="w-full"
                    style={{ height: 34 }}
                    options={deptSelectOptions}
                    optionRender={(opt) => (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate">{opt.data.label}</span>
                        <span className="tabular-nums text-[11px] text-slate-400">{opt.data.count}</span>
                      </div>
                    )}
                  />
                  <Select
                    size="small"
                    showSearch
                    optionFilterProp="label"
                    aria-label="筛选负责人" popupMatchSelectWidth={208} notFoundContent="未找到负责人"
                    value={ownerFilter}
                    onChange={(val) => setOwnerFilter(val || '全部负责人')}
                    className="w-full"
                    style={{ height: 34 }}
                    options={ownerSelectOptions}
                    optionRender={(opt) => (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 truncate">
                          <span>{opt.data.label}</span>
                          {'resigned' in opt.data && opt.data.resigned && (
                            <span className="rounded bg-rose-50 px-1 text-[10px] text-[#DC2626]">离职</span>
                          )}
                        </span>
                        <span className="tabular-nums text-[11px] text-slate-400">{opt.data.count}</span>
                      </div>
                    )}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  {archiveAdvFilterCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDeptFilter('全部部门');
                        setOwnerFilter('全部负责人');
                      }}
                      className="text-xs font-medium text-[#2356D8]"
                    >
                      重置部门与人员
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileFilterOpen(false);
                      openBatchHandover();
                    }}
                    className="oa-btn-transfer h-8 px-3 text-xs"
                  >
                    <DuoPaperJetIcon className="h-3.5 w-3.5" />
                    <span>离职/调岗交接</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* 平板与桌面端紧凑工具条（lg/1024px+ 严守单行不折行） */}
        <div className="hidden min-w-0 flex-wrap items-center gap-1.5 md:flex lg:flex-nowrap">
          <SegmentedTabs
            layoutId="cus-archive-scope"
            value={scopeTab}
            onChange={(v) => setScopeTab(v as ArchiveScopeTab)}
            className="!flex-nowrap [&>button]:!px-1.5 xl:[&>button]:!px-2"
            options={[
              { value: 'all', label: '全公司', count: stats.total },
              { value: 'mine', label: '我负责', count: stats.mine },
              { value: 'others', label: '他人', count: stats.others },
              { value: 'pendingHandover', label: '待交接', count: stats.needHandover },
              { value: 'publicSea', label: '公海池', count: stats.publicSea },
            ]}
          />
          {scopeTab !== 'publicSea' && <>
          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            aria-label="筛选部门" popupMatchSelectWidth={208} notFoundContent="未找到部门"
            value={deptFilter}
            onChange={(val) => {
              setDeptFilter(val || '全部部门');
              setOwnerFilter('全部负责人');
            }}
            className="w-[112px] shrink-0 xl:w-[120px]" style={{ height: 32 }}
            options={deptSelectOptions}
            optionRender={(opt) => (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate">{opt.data.label}</span>
                <span className="tabular-nums text-[11px] text-slate-400">{opt.data.count}</span>
              </div>
            )}
          />
          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            aria-label="筛选负责人" popupMatchSelectWidth={208} notFoundContent="未找到负责人"
            value={ownerFilter}
            onChange={(val) => setOwnerFilter(val || '全部负责人')}
            className="w-[112px] shrink-0 xl:w-[120px]" style={{ height: 32 }}
            options={ownerSelectOptions}
            optionRender={(opt) => (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 truncate">
                  <span>{opt.data.label}</span>
                  {'resigned' in opt.data && opt.data.resigned && (
                    <span className="rounded bg-rose-50 px-1 text-[10px] text-[#DC2626]">离职</span>
                  )}
                </span>
                <span className="tabular-nums text-[11px] text-slate-400">{opt.data.count}</span>
              </div>
            )}
          />
          </>}
        </div>

        <div className="hidden w-full shrink-0 items-center justify-between gap-1.5 md:flex xl:w-auto xl:justify-end">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜企业 / 归属人"
            widthClass="w-44 xl:w-48"
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setRecordsTab(stats.pendingClaims > 0 ? 'claims' : 'transfers');
                setRecordsDrawerOpen(true);
              }}
              className="oa-btn-ghost h-8 px-2 text-xs whitespace-nowrap xl:px-2.5"
            >
              <History className="h-3.5 w-3.5 text-[#2356D8]" />
              <span className="hidden xl:inline">申请与交接</span>
              <span className="xl:hidden">记录</span>
              {stats.pendingClaims > 0 && (
                <span className="rounded-full bg-[#DC2626] px-1.5 py-0.2 text-[10px] font-bold tabular-nums text-white">
                  {stats.pendingClaims}
                </span>
              )}
            </button>
            {scopeTab === 'publicSea' ? policyAction : (
            <button
              type="button"
              onClick={openBatchHandover}
              className="oa-btn-ghost h-8 px-2 text-xs whitespace-nowrap xl:px-2.5"
            >
              <ArrowRightLeft className="h-3.5 w-3.5 text-[#0E7490]" />
              <span>交接{checkedIds.length > 0 ? ` (${checkedIds.length})` : ''}</span>
            </button>
            )}
            <button
              type="button"
              onClick={() => {
                setCreateOpen(true);
                void customerApi
                  .searchCustomerDirectory({ currentUserName: meName }, { fallbackCustomers: customers, canViewRecord })
                  .catch(() => {});
              }}
              className="oa-btn-brand h-8 px-2.5 text-xs whitespace-nowrap xl:px-3"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">新增客户</span>
              <span className="xl:hidden">新增</span>
            </button>
          </div>
        </div>
      </FilterToolbar>

      <Modal
        open={policies !== null}
        title="公海回收规则"
        icon={<SlidersHorizontal className="h-4 w-4" />}
        tone="brand"
        maxWidthClass="max-w-lg"
        onClose={() => !policyBusy && setPolicies(null)}
        footer={
          <>
            <button
              type="button"
              disabled={policyBusy}
              onClick={() => setPolicies(null)}
              className="oa-btn-ghost h-8 text-xs active:scale-[0.98]"
            >
              取消
            </button>
            <button
              type="button"
              className="oa-btn-brand h-8 text-xs active:scale-[0.98]"
              disabled={policyBusy || !policies?.length}
              onClick={() => {
                if (!policies) return;
                if (
                  policies.some(
                    (p) =>
                      p.enabled &&
                      (!Number.isInteger(p.maxUnfollowedDays) ||
                        p.maxUnfollowedDays < 1 ||
                        !Number.isInteger(p.warnBeforeDays) ||
                        p.warnBeforeDays < 0 ||
                        p.warnBeforeDays >= p.maxUnfollowedDays ||
                        !Number.isInteger(p.cooldownDays) ||
                        p.cooldownDays < 0)
                  )
                ) {
                  pushToast('请填写有效天数，提前提醒须早于回收日', 'warning');
                  return;
                }
                void editPolicies(policies);
              }}
            >
              {policyBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {policyBusy ? '保存中...' : '保存规则'}
            </button>
          </>
        }
      >
        <div className="divide-y divide-[#EDF2F7] text-xs tabular-nums">
          {policies?.map((row, i) => {
            const patch = (value: Partial<PublicSeaPolicy>) =>
              setPolicies(policies.map((p, k) => (k === i ? { ...p, ...value } : p)));
            const invalidWarn =
              row.enabled &&
              Number.isFinite(row.warnBeforeDays) &&
              Number.isFinite(row.maxUnfollowedDays) &&
              row.warnBeforeDays >= row.maxUnfollowedDays;
            return (
              <div key={row.tier} className="space-y-2.5 py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <StatusBadge value={row.tier} />
                    <span className="text-[11px] text-slate-400">
                      {row.enabled ? '开启超期自动回收' : '不自动回收'}
                    </span>
                  </div>
                  <Switch
                    size="small"
                    aria-label={row.tier}
                    checked={row.enabled}
                    onChange={(enabled) => patch({ enabled })}
                  />
                </div>
                {row.enabled && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {(
                      [
                        ['maxUnfollowedDays', '未跟进回收'],
                        ['warnBeforeDays', '提前提醒'],
                        ['cooldownDays', '认领冷却'],
                      ] as const
                    ).map(([field, label]) => (
                      <label key={field} className="block text-[11px] font-medium text-slate-600">
                        <span>{label}</span>
                        <div className="relative mt-1">
                          <input
                            className={`oa-input h-8 w-full pr-7 text-right font-mono tabular-nums ${
                              field === 'warnBeforeDays' && invalidWarn
                                ? '!border-[#DC2626] focus:!ring-rose-500/15'
                                : ''
                            }`}
                            type="number"
                            min={field === 'maxUnfollowedDays' ? 1 : 0}
                            value={Number.isFinite(row[field]) ? row[field] : ''}
                            onChange={(e) => patch({ [field]: e.currentTarget.valueAsNumber })}
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">
                            天
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>
                )}
                {invalidWarn && (
                  <div className="text-[11px] font-medium text-[#DC2626]">
                    提前提醒天数需小于未跟进回收天数
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Modal>

      {/* 全司客户台账：SavedViewBar + 手机端商业档案卡片流 + 平板列分层 + 桌面全列 */}
      <DataTableCard className="!mx-3 sm:!mx-4 lg:!mx-6">
        {remote && !directoryLoading && (!remoteDirectoryBase || !remoteScopedIds) && scopeTab !== 'publicSea' && (
          <div role="alert" className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            {remoteDirectoryBase ? '客户详情加载失败' : '客户目录加载失败'}
            <button type="button" className="oa-btn-ghost h-8 text-xs" onClick={() => setReloadSeq((n) => n + 1)}>重新加载</button>
          </div>
        )}
        <div className="border-b border-[#EDF2F7] bg-[#FAFBFD]/75 px-3.5 py-1.5 sm:px-4">
          <SavedViewBar
            pageCode="customer-archive"
            currentFilters={{
              scopeTab,
              deptFilter,
              ownerFilter,
              keyword: keyword.trim(),
            }}
            onApplyView={(f) => {
              const validScopes: ArchiveScopeTab[] = [
                'all',
                'mine',
                'others',
                'pendingHandover',
                'publicSea',
              ];
              const nextScope = validScopes.includes(f.scopeTab as ArchiveScopeTab)
                ? (f.scopeTab as ArchiveScopeTab)
                : 'all';
              setScopeTab(nextScope);
              setDeptFilter(typeof f.deptFilter === 'string' && f.deptFilter ? f.deptFilter : '全部部门');
              setOwnerFilter(typeof f.ownerFilter === 'string' && f.ownerFilter ? f.ownerFilter : '全部负责人');
              setKeyword(typeof f.keyword === 'string' ? f.keyword : '');
            }}
          />
        </div>
        {/* 手机端批量选择交接条 */}
        {isMobile && checkedIds.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-b border-[#C7D8FE] bg-[#EEF3FF] px-3.5 py-2 text-xs">
            <span className="font-semibold tabular-nums text-[#1D46B8]">
              已选 {checkedIds.length} 家客户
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
                onClick={openBatchHandover}
                className="oa-btn-transfer h-8 px-3 text-xs"
              >
                <DuoPaperJetIcon className="h-3.5 w-3.5" />
                批量交接
              </button>
            </div>
          </div>
        )}

        {/* 手机端（<768px）：商业客户档案卡片流 */}
        <div className="divide-y divide-[#EDF2F7] md:hidden">
          {directoryLoading && remote && remoteDirectoryBase === null ? (
            Array.from({ length: 4 }).map((_, idx) => (
              <div key={`mob-sk-${idx}`} className="space-y-2.5 px-3.5 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-4 w-3/5 animate-pulse rounded bg-slate-200/80" />
                  <div className="h-5 w-14 animate-pulse rounded-full bg-slate-100" />
                </div>
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="h-7 animate-pulse rounded bg-slate-100" />
                  <div className="h-7 animate-pulse rounded bg-slate-100" />
                  <div className="h-7 animate-pulse rounded bg-slate-100" />
                </div>
              </div>
            ))
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-12 text-center text-xs text-slate-400">
              <span>暂无匹配的客户</span>
              {(keyword ||
                deptFilter !== '全部部门' ||
                ownerFilter !== '全部负责人' ||
                scopeTab !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyword('');
                    setDeptFilter('全部部门');
                    setOwnerFilter('全部负责人');
                    setScopeTab('all');
                  }}
                  className="oa-btn-subtle h-8 px-3 text-xs"
                >
                  重置筛选条件
                </button>
              )}
            </div>
          ) : (
            filtered.map((c) => {
              const resigned = remote ? c.ownerResigned === true : isResignedOwner(c.salesOwner);
              const unfollowed = c.unfollowedDays ?? 0;
              const isMine = owned(c);
              const canViewDetail = canViewArchiveCustomer(c);
              const creditCode = getCustomerCreditCode(c);
              const deptDisplay = getCustomerDept(c);
              const activeProjCount = remote
                ? c.projectCount ?? 0
                : projects.filter(
                    (p) => p.customerName === c.name && p.projectStatus === '跟单中'
                  ).length;
              const pendingReq = pendingClaimMap.get(c.id);
              const isSelected = selected.has(c.id);
              const health = computeCustomerHealth(c);
              const inPublicSea = isPublicSeaCustomer(c);

              return (
                <div
                  key={c.id}
                  onClick={() => {
                    if (canViewDetail) {
                      setActiveCustomerId(c.id);
                    } else {
                      openClaimModal(c);
                    }
                  }}
                  className={`cursor-pointer px-3.5 py-3 text-xs transition-colors active:bg-[#F5F8FF] ${
                    isSelected ? 'bg-[#EEF3FF]/60' : 'bg-white'
                  }`}
                >
                  {/* 顶行：勾选 + 完整公司名 + 活跃状态 */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      {selectCustomer(c)}
                      <div className="min-w-0 flex-1">
                        <div className="break-words text-sm font-semibold text-slate-900">
                          {c.name}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-400">
                          {canViewDetail && c.isIronTriangle && <IronTriangleBadge compact />}
                          {canViewDetail && c.isMspClient && <MspBadge compact />}
                          {(canViewDetail || inPublicSea) && (
                            <span
                              className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                                health.tone === 'emerald'
                                  ? 'bg-emerald-50 text-[#0F8A5F]'
                                  : health.tone === 'amber'
                                  ? 'bg-amber-50 text-[#B45309]'
                                  : 'bg-rose-50 text-[#DC2626]'
                              }`}
                            >
                              <HeartPulse className="h-2.5 w-2.5" />
                              {health.score}
                            </span>
                          )}
                          {(() => {
                            const masked = maskCreditCode(creditCode, canViewDetail);
                            return masked && masked !== '—' && masked !== '-' ? (
                              <span className="font-mono">{masked}</span>
                            ) : null;
                          })()}
                          {c.industry1 && <span>{c.industry1}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {resigned ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                          <UserMinus className="h-3 w-3" />
                          待交接
                        </span>
                      ) : unfollowed >= 30 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200">
                          <Clock className="h-3 w-3" />
                          沉默{unfollowed}天
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200">
                          {c.activeStatus || '活跃跟进'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 中区：客户层级 + 在跟项目 + 最近跟进微条（单层细分割线，无嵌套灰盒） */}
                  <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#EDF2F7] pt-2">
                    <div className="min-w-0">
                      <div className="text-[10px] text-slate-400">客户层级</div>
                      <div className="mt-0.5">
                        {canViewDetail ? (
                          <span className="font-semibold text-[#1D46B8]">
                            {tierDisplay(c.tier)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 font-medium text-slate-400">
                            <Lock className="h-2.5 w-2.5" />
                            受限
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0 text-center">
                      <div className="text-[10px] text-slate-400">在跟项目</div>
                      <div className="mt-0.5 font-bold tabular-nums text-slate-800">
                        {canViewDetail ? `${activeProjCount} 个` : '—'}
                      </div>
                    </div>

                    <div className="min-w-0 text-right tabular-nums">
                      <div className="text-[10px] text-slate-400">最近跟进</div>
                      <div className="mt-0.5 truncate font-semibold text-slate-700">
                        {canViewDetail
                          ? c.lastVisitAt || '待跟进'
                          : remote
                          ? c.followStatus || '—'
                          : resigned
                          ? '原归属离职'
                          : unfollowed >= 30
                          ? '超30天未访'
                          : '近30天活跃'}
                      </div>
                    </div>
                  </div>

                  {/* 底行：归属销售与部门 + 快捷操作按钮 */}
                  <div
                    className="mt-2.5 flex items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <AvatarChip name={c.salesOwner} showName size="sm" />
                      {isMine && (
                        <span className="shrink-0 rounded bg-[#EEF3FF] px-1 text-[9.5px] font-bold text-[#1D46B8]">
                          我
                        </span>
                      )}
                      {resigned && (
                        <span className="shrink-0 rounded bg-rose-50 px-1 text-[9.5px] font-bold text-[#DC2626]">
                          离职
                        </span>
                      )}
                      <span className="truncate text-[10.5px] text-slate-400">
                        · {deptDisplay.replace(/（.*?）/, '')}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {canViewDetail && (
                        <button
                          type="button"
                          onClick={() => setActiveCustomerId(c.id)}
                          className="inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-[11.5px] font-semibold text-slate-700 active:bg-[#F3F6FA]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          360°
                        </button>
                      )}
                      {inPublicSea && !isMine ? (
                        <button
                          type="button"
                          disabled={claimingCustomerId === c.id}
                          onClick={() => void handleOneClickPublicSeaClaim(c)}
                          className="inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-lg bg-[#2356D8] px-2.5 text-[11.5px] font-semibold text-white transition active:scale-[0.97] active:bg-[#1B44B0] disabled:opacity-50"
                        >
                          {claimingCustomerId === c.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <UserCheck className="h-3.5 w-3.5" />
                          )}
                          {claimingCustomerId === c.id ? '认领中...' : '一键认领'}
                        </button>
                      ) : pendingReq ? (
                        <button
                          type="button"
                          onClick={() => {
                            setRecordsTab('claims');
                            setRecordsDrawerOpen(true);
                          }}
                          className="inline-flex min-h-[34px] items-center whitespace-nowrap rounded-lg bg-amber-50 px-2.5 text-[11.5px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200"
                        >
                          审批中
                        </button>
                      ) : !isMine ? (
                        <button
                          type="button"
                          onClick={() => openClaimModal(c)}
                          className="inline-flex min-h-[34px] items-center gap-1 whitespace-nowrap rounded-lg border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11.5px] font-semibold text-[#1D46B8] active:bg-[#DCE7FF]"
                        >
                          <Send className="h-3 w-3" />
                          申请划转
                        </button>
                      ) : null}
                      {canViewDetail && (isMine || canApproveOrHandoverAll) && (
                        <button
                          type="button"
                          onClick={() => openHandoverForSingle(c)}
                          className="inline-flex min-h-[34px] items-center whitespace-nowrap rounded-lg border border-[#DCE3EE] bg-white px-2.5 text-[11.5px] font-medium text-slate-600 active:bg-[#F3F6FA]"
                        >
                          交接
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 平板与桌面端（>=768px）：严格列分层确保 768px / 1024px / 1440px 操作列 100% 完整无裁切 */}
        <div className="hidden overflow-x-auto md:block">
          <table className="oa-table w-full text-xs">
            <thead>
              <tr>
                <th className="w-8 pl-3.5 pr-1 py-2.5">
                  {scopeTab !== 'publicSea' && (
                    <input
                      type="checkbox"
                      aria-label="全选当前可交接客户"
                      disabled={!selectableIds.length}
                      checked={selectableIds.length > 0 && checkedIds.length === selectableIds.length}
                      ref={(el) => {
                        if (el) el.indeterminate = checkedIds.length > 0 && checkedIds.length < selectableIds.length;
                      }}
                      onChange={(event) => setSelectedIds(event.target.checked ? selectableIds : [])}
                      className="h-4 w-4 cursor-pointer disabled:cursor-not-allowed"
                    />
                  )}
                </th>
                <th className="whitespace-nowrap px-2 py-2.5">客户名称与行业</th>
                <th className="whitespace-nowrap px-2 py-2.5">归属人与部门</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">活跃度</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">层级</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 text-center xl:table-cell">在跟项目</th>
                <th className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">最近跟进</th>
                <th className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {directoryLoading && remote && remoteDirectoryBase === null ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={`dt-sk-${idx}`} className="border-t border-[#EDF2F7]">
                    <td className="py-3 pl-3.5 pr-1">
                      <div className="h-3.5 w-3.5 animate-pulse rounded bg-slate-200/80" />
                    </td>
                    <td className="px-2 py-3">
                      <div className="h-4 w-44 animate-pulse rounded bg-slate-200/80" />
                      <div className="mt-1.5 h-3 w-28 animate-pulse rounded bg-slate-100" />
                    </td>
                    <td className="px-2 py-3">
                      <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
                    </td>
                    <td className="hidden px-2 py-3 lg:table-cell">
                      <div className="h-5 w-20 animate-pulse rounded-full bg-slate-100" />
                    </td>
                    <td className="hidden px-2 py-3 xl:table-cell">
                      <div className="h-5 w-14 animate-pulse rounded-full bg-slate-100" />
                    </td>
                    <td className="hidden px-2 py-3 xl:table-cell">
                      <div className="mx-auto h-4 w-8 animate-pulse rounded bg-slate-100" />
                    </td>
                    <td className="hidden px-2 py-3 xl:table-cell">
                      <div className="h-4 w-20 animate-pulse rounded bg-slate-100" />
                    </td>
                    <td className="py-3 pl-2 pr-4">
                      <div className="ml-auto h-6 w-24 animate-pulse rounded-full bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title="暂无匹配的客户"
                  onReset={
                    keyword || deptFilter !== '全部部门' || ownerFilter !== '全部负责人' || scopeTab !== 'all'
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
                  const resigned = remote ? c.ownerResigned === true : isResignedOwner(c.salesOwner);
                  const unfollowed = c.unfollowedDays ?? 0;
                  const isMine = owned(c);
                  const canViewDetail = canViewArchiveCustomer(c);
                  const creditCode = getCustomerCreditCode(c);
                  const maskedCredit = maskCreditCode(creditCode, canViewDetail);
                  const hasCreditText = Boolean(maskedCredit && maskedCredit !== '—' && maskedCredit !== '-');
                  const deptDisplay = getCustomerDept(c);
                  const activeProjCount = remote
                    ? c.projectCount ?? 0
                    : projects.filter(
                        (p) => p.customerName === c.name && p.projectStatus === '跟单中'
                      ).length;
                  const pendingReq = pendingClaimMap.get(c.id);
                  const health = computeCustomerHealth(c);
                  const inPublicSea = isPublicSeaCustomer(c);

                  return (
                    <tr
                      key={c.id}
                      onClick={() => {
                        if (canViewDetail) {
                          setActiveCustomerId(c.id);
                        } else {
                          openClaimModal(c);
                        }
                      }}
                      className={`oa-row group cursor-pointer focus-within:bg-[#F5F8FF] ${selected.has(c.id) ? 'oa-row-selected' : ''}`}
                    >
                      <td className="pl-3.5 pr-1 py-2.5" onClick={(e) => e.stopPropagation()}>
                        {selectCustomer(c)}
                      </td>

                      <td className="max-w-[230px] px-2 py-2.5 lg:max-w-[250px]">
                        <div className="flex items-center gap-1 font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          <button
                            type="button"
                            className="min-w-0 truncate rounded text-left"
                            title={c.name}
                            aria-haspopup="dialog"
                            aria-label={`${canViewDetail ? '查看客户' : '申请划转'}${c.name}`}
                          >
                            {c.name}
                          </button>
                          <span className="hidden shrink-0 items-center gap-1 xl:inline-flex">
                            {canViewDetail && c.isIronTriangle && <IronTriangleBadge compact />}
                            {canViewDetail && c.isMspClient && <MspBadge compact />}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-400">
                          <span className="inline-flex shrink-0 items-center gap-1 xl:hidden">
                            {canViewDetail && c.isIronTriangle && <IronTriangleBadge compact />}
                            {canViewDetail && c.isMspClient && <MspBadge compact />}
                          </span>
                          {hasCreditText && (
                            <span className="truncate font-mono">{maskedCredit}</span>
                          )}
                          {c.industry1 && (
                            <span className="shrink-0">
                              {hasCreditText ? `· ${c.industry1}` : c.industry1}
                            </span>
                          )}
                          {canViewDetail && (
                            <span className="shrink-0 font-medium text-[#1D46B8] xl:hidden">
                              · {tierDisplay(c.tier)}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="max-w-[155px] px-2 py-2.5 lg:max-w-[170px]">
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
                        <div
                          className="mt-0.5 truncate text-[10.5px] text-slate-400"
                          title={deptDisplay}
                        >
                          {deptDisplay.replace(/（.*?）/, '')}
                          {emp?.manager && emp.manager !== '-' ? ` · ${emp.manager}` : ''}
                        </div>
                      </td>

                      <td className="hidden whitespace-nowrap px-2 py-2.5 lg:table-cell">
                        <div className="flex items-center gap-1.5">
                          {resigned ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#DC2626] ring-1 ring-inset ring-rose-200">
                              <UserMinus className="h-3 w-3" />
                              待交接
                            </span>
                          ) : unfollowed >= 30 ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[#B45309] ring-1 ring-inset ring-amber-200">
                              <Clock className="h-3 w-3" />
                              沉默 {unfollowed}天
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200">
                              {c.activeStatus || '活跃跟进'}
                            </span>
                          )}
                          {(canViewDetail || inPublicSea) && (
                            <Tooltip title={`客户健康度 ${health.score}/100（${health.level}）`}>
                              <span
                                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums ring-1 ring-inset ${
                                  health.tone === 'emerald'
                                    ? 'bg-emerald-50/70 text-[#0F8A5F] ring-emerald-200/80'
                                    : health.tone === 'amber'
                                    ? 'bg-amber-50/70 text-[#B45309] ring-amber-200/80'
                                    : 'bg-rose-50/70 text-[#DC2626] ring-rose-200/80'
                                }`}
                              >
                                <HeartPulse className="h-2.5 w-2.5" />
                                {health.score}
                              </span>
                            </Tooltip>
                          )}
                        </div>
                      </td>

                      <td className="hidden whitespace-nowrap px-2 py-2.5 xl:table-cell">
                        {canViewDetail ? (
                          <span title={tierDisplay(c.tier)}>
                            <StatusBadge value={c.tier} />
                          </span>
                        ) : (
                          <Tooltip title="他人名下客户仅展示归属与活跃度">
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-500">
                              <Lock className="h-2.5 w-2.5" />
                              受限
                            </span>
                          </Tooltip>
                        )}
                      </td>

                      <td className="hidden whitespace-nowrap px-2 py-2.5 text-center xl:table-cell">
                        {canViewDetail ? (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                              activeProjCount > 0
                                ? 'bg-[#EEF3FF] text-[#1D46B8]'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {activeProjCount}
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      <td className="hidden whitespace-nowrap px-2 py-2.5 tabular-nums text-slate-500 xl:table-cell">
                        {canViewDetail ? (
                          <>
                            <div>{c.lastVisitAt}</div>
                            {c.lastVisitAt !== '待跟进' && (
                              <div className="text-[10.5px] text-slate-400">{unfollowed}天前</div>
                            )}
                          </>
                        ) : (
                          <div className="text-[11px] text-slate-400">
                            {remote
                              ? c.followStatus
                              : resigned
                              ? '原归属离职'
                              : unfollowed >= 30
                              ? '超 30 天未跟进'
                              : '近 30 天活跃'}
                          </div>
                        )}
                      </td>

                      <td
                        className="whitespace-nowrap pl-2 pr-4 py-2.5 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canViewDetail && (
                            <button
                              type="button"
                              onClick={() => setActiveCustomerId(c.id)}
                              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#DCE3EE] bg-white px-2.5 text-[11px] font-medium text-slate-700 transition hover:border-[#2356D8] hover:text-[#1D46B8]"
                            >
                              <Eye className="h-3 w-3 shrink-0" />
                              <span>360°</span>
                            </button>
                          )}

                          {inPublicSea && !isMine ? (
                            <button
                              type="button"
                              disabled={claimingCustomerId === c.id}
                              onClick={() => void handleOneClickPublicSeaClaim(c)}
                              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#2356D8] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#1B44B0] active:scale-[0.97] disabled:opacity-50"
                            >
                              {claimingCustomerId === c.id ? (
                                <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                              ) : (
                                <UserCheck className="h-3 w-3 shrink-0" />
                              )}
                              <span>{claimingCustomerId === c.id ? '认领中...' : '一键认领'}</span>
                            </button>
                          ) : pendingReq ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRecordsTab('claims');
                                setRecordsDrawerOpen(true);
                              }}
                              className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full bg-amber-50 px-2.5 text-[11px] font-semibold text-[#B45309] ring-1 ring-inset ring-amber-200 hover:bg-amber-100"
                            >
                              审批中
                            </button>
                          ) : !isMine ? (
                            <button
                              type="button"
                              onClick={() => openClaimModal(c)}
                              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#C7D8FE] bg-[#EEF3FF] px-2.5 text-[11px] font-semibold text-[#1D46B8] transition hover:bg-[#DCE7FF]"
                            >
                              <Send className="h-3 w-3 shrink-0" />
                              <span>申请划转</span>
                            </button>
                          ) : null}

                          {canViewDetail && (isMine || canApproveOrHandoverAll) && (
                            <button
                              type="button"
                              onClick={() => openHandoverForSingle(c)}
                              className="inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full border border-[#DCE3EE] bg-white px-2.5 text-[11px] font-medium text-slate-600 transition hover:border-[#2356D8] hover:text-[#1D46B8]"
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
          total={archiveCustomers.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '我负责', value: `${stats.mine} 家`, tone: 'brand' },
            { label: '待交接', value: `${stats.needHandover} 家`, tone: 'rose' },
          ]}
        />
      </DataTableCard>

      {/* 客户归属划转申请弹窗 */}
      <Modal
        open={Boolean(claimTarget)}
        onClose={() => { if (!claimSubmitting) setClaimTarget(null); }}
        title="申请客户归属划转"
        subtitle={claimTarget ? `${claimTarget.name} · 当前归属 ${claimTarget.salesOwner}` : ''}
        icon={<Send className="h-4 w-4" />}
        footer={
          <>
            <button
              type="button"
              disabled={claimSubmitting}
              onClick={() => setClaimTarget(null)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={claimSubmitting}
              onClick={submitClaim}
              className="oa-btn-brand text-xs"
            >
              {claimSubmitting ? '提交中...' : '提交划转申请'}
            </button>
          </>
        }
      >
        {claimTarget && (
          <div className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3 sm:grid-cols-2">
              <div>
                <div className="text-[11px] text-slate-400">当前负责人</div>
                <div className="mt-0.5 font-semibold text-slate-900">
                  {claimTarget.salesOwner}（
                  {(getCustomerDept(claimTarget)).replace(/（.*?）/, '')}）
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">审批人</div>
                <div className="mt-0.5 font-semibold text-[#1D46B8]">
                  {(() => {
                    const m = empMap.get(claimTarget.salesOwner)?.manager;
                    return m && m !== '-' ? m : '有审批权限的主管';
                  })()}

                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">活跃状态</div>
                <div className="mt-0.5 font-medium tabular-nums text-slate-700">
                  {isResignedOwner(claimTarget.salesOwner)
                    ? '原负责人已离职'
                    : (claimTarget.unfollowedDays ?? 0) >= 30
                    ? `沉默 ${claimTarget.unfollowedDays} 天`
                    : claimTarget.activeStatus || '近 30 天活跃'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">信用代码</div>
                <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                  {maskCreditCode(getCustomerCreditCode(claimTarget), canViewRecord(claimTarget))}
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">申请类型 *</label>
              <Select
                className="w-full"
                aria-label="申请类型"
                value={claimReasonType}
                onChange={(v) => setClaimReasonType(v)}
                options={CLAIM_REASON_OPTIONS}
              />
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-600">关系与跟进说明 *</label>
              <Input.TextArea
                rows={3}
                aria-label="关系与跟进说明"
                value={claimDesc}
                onChange={(e) => setClaimDesc(e.target.value)}
                placeholder="填写关键人关系、近期项目机会或接手计划"
              />
            </div>
          </div>
        )}
      </Modal>

      {/* 离职 / 调岗一键批量交接工作台弹窗 */}
      <Modal
        open={handoverOpen}
        onClose={() => { if (!handoverSubmitting) setHandoverOpen(false); }}
        title="客户交接工作台"
        icon={<ArrowRightLeft className="h-4 w-4" />}
        tone="emerald"
        maxWidthClass="max-w-xl"
        footer={
          <>
            <button
              type="button"
              disabled={handoverSubmitting}
              onClick={() => setHandoverOpen(false)}
              className="oa-btn-ghost text-xs"
            >
              取消
            </button>
            <button
              type="button"
              disabled={handoverSubmitting || handoverTargetCustomers.length === 0}
              onClick={submitHandover}
              className="oa-btn-brand text-xs disabled:opacity-50"
            >
              {handoverSubmitting
                ? '交接中...'
                : `确认交接（${handoverTargetCustomers.length} 家）`}
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={handoverMode === 'byOwner'}
              onClick={() => setHandoverMode('byOwner')}
              className={`rounded-xl border p-3 text-left transition ${
                handoverMode === 'byOwner'
                  ? 'border-[#2356D8] bg-[#EEF3FF]/60 ring-1 ring-[#2356D8]'
                  : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
              }`}
            >
              <div className="font-semibold text-slate-900">按原负责人整批交接</div>
              <div className="mt-0.5 text-[11px] text-slate-500">离职或调岗全量移交</div>
            </button>
            <button
              type="button"
              aria-pressed={handoverMode === 'selected'}
              onClick={() => setHandoverMode('selected')}
              className={`rounded-xl border p-3 text-left transition ${
                handoverMode === 'selected'
                  ? 'border-[#2356D8] bg-[#EEF3FF]/60 ring-1 ring-[#2356D8]'
                  : 'border-[#E2E8F0] bg-white hover:border-[#9BB8FD]'
              }`}
            >
              <div className="font-semibold text-slate-900">指定客户批量交接</div>
              <div className="mt-0.5 tabular-nums text-[11px] text-slate-500">
                已选 {handoverCustomerIds.length} 家
              </div>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {handoverMode === 'byOwner' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="font-medium text-slate-600">原负责人 *</label>
                  {!canApproveOrHandoverAll && (
                    <span className="inline-flex items-center gap-1 rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                      <Lock className="h-2.5 w-2.5" />
                      仅限本人
                    </span>
                  )}
                </div>
                <Select
                  className="w-full"
                  showSearch
                  disabled={!canApproveOrHandoverAll}
                  optionFilterProp="label"
                  value={canApproveOrHandoverAll ? handoverFromOwner : meName}
                  onChange={(name) => {
                    if (!canApproveOrHandoverAll) return;
                    setHandoverFromOwner(name);
                    if (handoverToOwner === name) {
                      const fallbackTo =
                        activeSalesEmployees.find((e) => e.name !== name)?.name || '';
                      setHandoverToOwner(remote ? '' : fallbackTo);
                    }
                  }}
                  options={handoverFromOptions}
                  optionRender={(opt) => (
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 truncate">
                        <AvatarChip name={opt.data.label} showName size="sm" />
                        {opt.data.resigned && (
                          <span className="rounded bg-rose-50 px-1 text-[10px] font-semibold text-[#DC2626]">
                            离职
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums text-[11px] text-slate-400">
                        {opt.data.count} 家
                      </span>
                    </div>
                  )}
                />
              </div>
            )}

            <div className={handoverMode === 'selected' ? 'sm:col-span-2' : ''}>
              <label className="mb-1.5 block font-medium text-slate-600">接收销售 *</label>
              <Select
                className="w-full"
                showSearch
                optionFilterProp="label"
                aria-label="接收销售"
                value={handoverToOwner || undefined}
                onChange={(val) => setHandoverToOwner(val)}
                placeholder="选择接收销售"
                options={handoverToOptions}
                optionRender={(opt) => (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <AvatarChip name={opt.data.label} showName size="sm" />
                    <span className="tabular-nums text-[11px] text-slate-400">
                      {opt.data.dept} · 现管 {opt.data.count} 家
                    </span>
                  </div>
                )}
              />
            </div>
          </div>

          {handoverMode === 'selected' && (
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">
                待交接客户（{handoverCustomerIds.length} 家）*
              </label>
              <Select
                mode="multiple"
                allowClear
                showSearch
                optionFilterProp="label"
                maxTagCount="responsive"
                className="w-full"
                aria-label="待交接客户"
                value={handoverCustomerIds}
                onChange={(ids) => setHandoverCustomerIds(ids)}
                placeholder="搜索并选择需要交接的客户"
                options={handoverCustomerOptions}
                optionRender={(opt) => (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-slate-800">{opt.data.label}</span>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {opt.data.owner}
                      {opt.data.resigned ? ' · 离职' : ''}
                    </span>
                  </div>
                )}
              />
            </div>
          )}

          {isFeatureEnabled('hr.core') && handoverRecs.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 font-medium text-slate-600">
                <Sparkles className="h-3.5 w-3.5 text-[#2356D8]" />
                <span>推荐接棒人选</span>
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
                      className={`inline-flex flex-wrap items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-[11px] ring-1 ring-inset transition ${
                        active
                          ? 'bg-[#EEF3FF] font-semibold text-[#1D46B8] ring-[#2356D8]'
                          : 'bg-[#FAFBFD] text-slate-600 ring-[#E2E8F0] hover:bg-white hover:text-[#2356D8]'
                      }`}
                    >
                      <span className="font-semibold text-slate-900">{rec.name}</span>
                      {rec.matchedVendors.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          {rec.matchedVendors.map((brand) => (
                            <VendorLogo
                              key={brand}
                              brand={brand}
                              size="xs"
                              variant="pill"
                              className="!px-1.5 !py-0 !text-[10px]"
                            />
                          ))}
                        </span>
                      )}
                      <span className="tabular-nums text-[10.5px] text-slate-500">
                        {canApproveOrHandoverAll ? `绩效 ${rec.perfGrade} 级 · ` : ''}现管 {rec.currentClients} 家
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">交接场景</label>
            <Select
              className="w-full"
              value={handoverReason}
              onChange={(v) => setHandoverReason(v)}
              options={HANDOVER_REASON_OPTIONS}
            />
          </div>

          {handoverMode === 'byOwner' && handoverTargetCustomers.length > 0 && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] p-3">
              <div className="mb-1.5 text-[11px] font-semibold tabular-nums text-slate-700">
                涉及客户（{handoverTargetCustomers.length} 家）
              </div>
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {handoverTargetCustomers.map((c) => (
                  <span
                    key={c.id}
                    className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-inset ring-[#DCE3EE]"
                  >
                    {c.shortName || c.name}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-3 py-2.5">
            <span className="font-medium tabular-nums text-slate-700">
              同步移交跟单中项目（{handoverAffectedProjectsCount} 个）
            </span>
            <Switch
              size="small"
              checked={handoverSyncProjects}
              onChange={setHandoverSyncProjects}
            />
          </div>

          <div>
            <label className="mb-1.5 block font-medium text-slate-600">交接说明</label>
            <Input.TextArea
              rows={2}
              value={handoverRemark}
              onChange={(e) => setHandoverRemark(e.target.value)}
              placeholder="关键人对接事项、在途项目备注"
            />
          </div>
        </div>
      </Modal>

      {/* 归属申请审批与交接记录抽屉 */}
      <Drawer
        open={recordsDrawerOpen}
        onClose={() => setRecordsDrawerOpen(false)}
        title="申请与交接记录"
        tone="brand"
        widthClass="max-w-2xl"
        bodyClassName="!px-3.5 !py-3.5 sm:!px-6 sm:!py-5"
      >
        <div className="space-y-4 text-xs">
          <SegmentedTabs
            layoutId="cus-archive-rec-tab"
            value={recordsTab}
            onChange={(v) => setRecordsTab(v as 'claims' | 'transfers')}
            options={[
              { value: 'claims', label: '归属划转申请', count: effectiveClaimRequests.length },
              { value: 'transfers', label: '客户交接台账', count: customerTransfers.length },
            ]}
          />

          <AnimatePresence mode="wait">
            {recordsTab === 'claims' ? (
              <motion.div
                key="claims-panel"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
                <DrawerSection title="归属划转审批单" tone="brand" noPadding>
              <div className="divide-y divide-[#EDF2F7]">
                {effectiveClaimRequests.length === 0 ? (
                  <div className="py-10 text-center text-slate-400">暂无归属申请记录</div>
                ) : (
                  effectiveClaimRequests.map((req) => (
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
                              ? '驳回'
                              : req.status === '已失效'
                              ? '已失效'
                              : '审批中'
                          }
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <span>{req.currentOwner}</span>
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          <strong className="text-[#1D46B8]">{req.applicant}</strong>
                        </span>
                        <span>· 审批人：{req.approver}</span>
                        <span>· {req.reasonType}</span>
                        <span className="tabular-nums">{req.createdAt}</span>
                      </div>
                      <div className="rounded-lg bg-[#F8FAFC] px-3 py-2 text-slate-600">
                        {req.relationDesc}
                      </div>
                      {canReviewClaim(req) && (
                        <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
                          <Input
                            size="small"
                            aria-label="审批意见"
                            value={reviewComments[req.id] || ''}
                            onChange={(e) =>
                              setReviewComments((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="审批意见（可选）"
                            className="w-full sm:max-w-xs sm:flex-1"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={reviewingClaimId === req.id}
                              onClick={() => void handleReviewClaim(req, '已驳回')}
                              className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-white px-3 text-xs font-semibold text-[#DC2626] hover:bg-rose-50 disabled:opacity-50 sm:h-7 sm:flex-none sm:px-2.5 sm:text-[11px]"
                            >
                              <X className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              驳回
                            </button>
                            <button
                              type="button"
                              disabled={reviewingClaimId === req.id}
                              onClick={() => void handleReviewClaim(req, '已同意')}
                              className="inline-flex h-9 flex-1 items-center justify-center gap-1 rounded-lg bg-[#0F8A5F] px-3 text-xs font-semibold text-white hover:bg-[#0B714D] disabled:opacity-50 sm:h-7 sm:flex-none sm:text-[11px]"
                            >
                              <Check className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              {reviewingClaimId === req.id ? '处理中...' : '同意划转'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
                </DrawerSection>
              </motion.div>
            ) : (
              <motion.div
                key="transfers-panel"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              >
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
                        <span className="inline-flex items-center gap-1">
                          <span>{tr.fromOwner}</span>
                          <ArrowRight className="h-3 w-3 text-slate-400" />
                          <strong className="text-[#0F8A5F]">{tr.toOwner}</strong>
                        </span>
                        {tr.syncedProjectCount > 0 && (
                          <span className="tabular-nums">
                            · 同步交接 {tr.syncedProjectCount} 个在跟项目
                          </span>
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
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </Drawer>

      <CustomerFormDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        existingCustomers={archiveCustomers}
        onCreated={() => setReloadSeq((n) => n + 1)}
        onRequestTransfer={(existingCustomer) => {
          setCreateOpen(false);
          openClaimModal(existingCustomer);
        }}
      />
      <Customer360Drawer
        customerId={activeCustomerId}
        initialCustomer={activeCustomer}
        onClose={() => setActiveCustomerId(null)}
        onUpdated={() => setReloadSeq((n) => n + 1)}
        onOpenProject={(pid) => {
          setActiveCustomerId(null);
          navigate(`/application/sales/projectManage?open=${encodeURIComponent(pid)}`);
        }}
      />
    </PageShell>
  );
};
