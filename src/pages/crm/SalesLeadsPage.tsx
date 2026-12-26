import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Package,
  Plus,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { StatusBadge } from '@/components/common/StatusBadge';
import { VendorLogo, isKnownVendor } from '@/components/common/VendorLogo';
import { Modal } from '@/components/common/Modal';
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
import {
  CodeChip,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import { API_MODE } from '@/services/http';
import {
  addLeadComment as addLeadCommentApi,
  calculateEquipmentTotal,
  claimLead as claimLeadApi,
  convertLeadToProject as convertLeadToProjectApi,
  createLead as createLeadApi,
  listLeads as listLeadsApi,
  safeRate,
} from '@/services/api/salesProject.api';
import { useOAStore } from '@/store/OAStoreContext';
import { getTodayStr } from '@/utils/date';
import type { EquipmentLineItem, LeadItem, ProjectRecord } from '@/types/oa';

const CONVERT_BRANDS = ['华为', '深信服', 'IP-guard', '文亭', '长亭', '天融信', '安恒'] as const;

function inferConvertPreset(lead: LeadItem): {
  brand: string;
  productName: string;
  model: string;
  unitPrice: number;
  projectSuffix: string;
} {
  const text = `${lead.customer} ${lead.comments.join(' ')}`.toLowerCase();
  if (/加密|终端|防泄密|dlp|ip-?guard|ipg/.test(text)) {
    return {
      brand: 'IP-guard',
      productName: '终端安全与数据防泄密平台',
      model: 'IPG-V4-ENT',
      unitPrice: 360000,
      projectSuffix: '终端防泄密建设',
    };
  }
  if (/sd-?wan|零信任|防火墙|隔离|超融合|深信服/.test(text)) {
    return {
      brand: '深信服',
      productName: '边界安全与零信任网关',
      model: 'AF-2000-FH',
      unitPrice: 280000,
      projectSuffix: '安全网关与组网建设',
    };
  }
  if (/交换机|100g|数据中心|全光|无线|华为/.test(text)) {
    return {
      brand: '华为',
      productName: '数据中心核心交换机',
      model: 'CE16804-B',
      unitPrice: 420000,
      projectSuffix: '数据中心网络建设',
    };
  }
  return {
    brand: '华为',
    productName: '网络与安全集成设备',
    model: 'STD-2026',
    unitPrice: 340000,
    projectSuffix: '网络与安全建设',
  };
}

function parseCommentEntry(raw: string): { author?: string; date?: string; body: string } {
  const m = raw.match(/^([^（(：:]+)[（(](\d{4}-\d{2}-\d{2})[）)][:：]\s*(.+)$/);
  if (m) {
    return { author: m[1].trim(), date: m[2], body: m[3].trim() };
  }
  return { body: raw };
}

function getDefaultSignDate(): string {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth() + 2, 15);
  return getTodayStr(next);
}

export const SalesLeadsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    visibleLeads,
    customers,
    methodologyConfig,
    addLead: addLeadInStore,
    claimLead: claimLeadInStore,
    commentLead: commentLeadInStore,
    convertLeadToProject: convertLeadInStore,
    pushToast,
  } = useOAStore();

  const currentUser = user?.name || '向望俊';
  const leadSources = methodologyConfig.options.customerSources;
  const riskOptions = methodologyConfig.options.riskTypes;

  // Remote 模式可选同步数据（mock 模式直接响应 OAStoreContext 实时状态）
  const [remoteLeads, setRemoteLeads] = useState<LeadItem[] | null>(null);
  const leads = useMemo(
    () => (API_MODE === 'remote' && remoteLeads ? remoteLeads : visibleLeads),
    [remoteLeads, visibleLeads]
  );

  const [tab, setTab] = useState<'pool' | 'mine'>('pool');
  const [mineStatusFilter, setMineStatusFilter] = useState<'全部' | '跟进中' | '已转项目'>('全部');
  const [keyword, setKeyword] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [sortState, setSortState] = useState<SortState | null>(null);

  // 防重入认领状态（同步 Ref + UI 禁用态双保险）
  const claimingRef = useRef<Set<string>>(new Set());
  const [claimingIds, setClaimingIds] = useState<Record<string, boolean>>({});

  // 新增线索弹窗
  const [createOpen, setCreateOpen] = useState(false);
  const [newCustomer, setNewCustomer] = useState('');
  const [newSource, setNewSource] = useState(leadSources[0] || '原厂生态协同');
  const [newNote, setNewNote] = useState('');
  const [creatingLead, setCreatingLead] = useState(false);

  // 跟进评论弹窗
  const [commentTargetId, setCommentTargetId] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // 一键转正式立项弹窗（带入客户信息与预估产品设备清单）
  const [convertTarget, setConvertTarget] = useState<LeadItem | null>(null);
  const [projName, setProjName] = useState('');
  const [projBrand, setProjBrand] = useState<string>('华为');
  const [projRiskType, setProjRiskType] = useState<ProjectRecord['riskType']>('无风险');
  const [projSignDate, setProjSignDate] = useState<string>(getDefaultSignDate);
  const [convertItems, setConvertItems] = useState<EquipmentLineItem[]>([]);
  const [manualFallbackAmount, setManualFallbackAmount] = useState('500000');
  const [converting, setConverting] = useState(false);

  const refreshRemoteLeads = useCallback(
    async (signal?: AbortSignal) => {
      if (API_MODE !== 'remote') return;
      try {
        const res = await listLeadsApi({}, visibleLeads, signal);
        if (res.source === 'remote') {
          setRemoteLeads(res.data);
        }
      } catch {
        // AbortError 或网络异常静默降级至本地状态
      }
    },
    [visibleLeads]
  );

  useEffect(() => {
    if (API_MODE !== 'remote') return;
    const ctrl = new AbortController();
    void refreshRemoteLeads(ctrl.signal);
    return () => ctrl.abort();
  }, [refreshRemoteLeads]);

  const isMyLead = useCallback(
    (l: LeadItem) => l.owner === currentUser || l.salesOwner === currentUser,
    [currentUser]
  );

  const commentTarget = useMemo(
    () => leads.find((l) => l.id === commentTargetId) || null,
    [leads, commentTargetId]
  );

  const matchedConvertCustomer = useMemo(
    () => (convertTarget ? customers.find((c) => c.name === convertTarget.customer) || null : null),
    [convertTarget, customers]
  );

  const convertEstimatedAmount = useMemo(() => {
    if (convertItems.length > 0) {
      return calculateEquipmentTotal(convertItems);
    }
    const parsed = Number(manualFallbackAmount);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [convertItems, manualFallbackAmount]);

  const pendingCount = useMemo(() => leads.filter((l) => l.status === '待认领').length, [leads]);
  const myLeads = useMemo(() => leads.filter(isMyLead), [leads, isMyLead]);
  const myFollowingCount = useMemo(
    () => myLeads.filter((l) => l.status === '跟进中').length,
    [myLeads]
  );
  const convertedCount = useMemo(() => leads.filter((l) => l.status === '已转项目').length, [leads]);
  const convRate = useMemo(() => Math.round(safeRate(convertedCount, leads.length, 0)), [convertedCount, leads.length]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    const base = leads.filter((l) => {
      if (tab === 'pool') {
        if (l.status !== '待认领') return false;
      } else {
        if (!isMyLead(l)) return false;
        if (mineStatusFilter !== '全部' && l.status !== mineStatusFilter) return false;
      }
      if (
        kw &&
        !l.customer.toLowerCase().includes(kw) &&
        !l.code.toLowerCase().includes(kw) &&
        !l.comments.some((c) => c.toLowerCase().includes(kw))
      ) {
        return false;
      }
      if (sourceFilter && l.source !== sourceFilter) return false;
      return true;
    });

    if (!sortState) return base;
    const { key, dir } = sortState;
    return [...base].sort((a, b) =>
      dir === 'asc'
        ? String(a[key as keyof LeadItem] ?? '').localeCompare(String(b[key as keyof LeadItem] ?? ''), 'zh-CN')
        : String(b[key as keyof LeadItem] ?? '').localeCompare(String(a[key as keyof LeadItem] ?? ''), 'zh-CN')
    );
  }, [leads, tab, mineStatusFilter, keyword, sourceFilter, isMyLead, sortState]);

  const handleClaimLead = async (item: LeadItem) => {
    if (claimingRef.current.has(item.id)) return;
    claimingRef.current.add(item.id);
    setClaimingIds((prev) => ({ ...prev, [item.id]: true }));

    try {
      const res = await claimLeadApi(item.id, {
        operator: currentUser,
        currentLeads: leads,
      });

      if (res.duplicateInFlight) return;

      if (res.conflict) {
        pushToast(res.message, 'warning');
        if (API_MODE === 'remote') {
          await refreshRemoteLeads();
        }
        return;
      }

      if (res.ok) {
        claimLeadInStore(item.id);
        if (API_MODE === 'remote' && res.data) {
          setRemoteLeads((prev) =>
            prev ? prev.map((l) => (l.id === item.id ? { ...l, ...res.data } : l)) : prev
          );
        }
      }
    } finally {
      claimingRef.current.delete(item.id);
      setClaimingIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  };

  const handleCreateLead = async () => {
    const cus = newCustomer.trim();
    if (!cus || creatingLead) return;
    setCreatingLead(true);
    try {
      const res = await createLeadApi({ customer: cus, source: newSource, note: newNote });
      addLeadInStore(cus, newSource, newNote);
      if (API_MODE === 'remote' && res.data) {
        setRemoteLeads((prev) => (prev ? [res.data, ...prev] : prev));
      }
      setNewCustomer('');
      setNewNote('');
      setCreateOpen(false);
      setTab('pool');
    } finally {
      setCreatingLead(false);
    }
  };

  const handleSubmitComment = async () => {
    if (!commentTarget || !commentInput.trim() || submittingComment) return;
    const text = commentInput.trim();
    setSubmittingComment(true);
    try {
      const res = await addLeadCommentApi(commentTarget.id, text, { operator: currentUser });
      commentLeadInStore(commentTarget.id, text);
      if (API_MODE === 'remote' && res.data) {
        setRemoteLeads((prev) =>
          prev
            ? prev.map((l) =>
                l.id === commentTarget.id
                  ? { ...l, comments: [...l.comments, res.data.entry] }
                  : l
              )
            : prev
        );
      }
      setCommentInput('');
      pushToast('已添加跟进记录', 'success');
    } finally {
      setSubmittingComment(false);
    }
  };

  const openConvertModal = (lead: LeadItem) => {
    const matched = customers.find((c) => c.name === lead.customer);
    const preset = inferConvertPreset(lead);
    const shortName = matched?.shortName || lead.customer.slice(0, 8);
    setConvertTarget(lead);
    setProjName(`${shortName}-${preset.projectSuffix}`);
    setProjBrand(preset.brand);
    setProjRiskType('无风险');
    setProjSignDate(getDefaultSignDate());
    setConvertItems([
      {
        id: `conv-item-${Date.now()}`,
        brand: preset.brand,
        productName: preset.productName,
        invoiceName: '网络与安全设备',
        model: preset.model,
        spec: '标准配置含原厂维保',
        unit: '套',
        qty: 1,
        unitPrice: preset.unitPrice,
        taxRate: 13,
        isStrategic: true,
      },
    ]);
    setManualFallbackAmount(String(preset.unitPrice));
  };

  const addConvertItemRow = () => {
    setConvertItems((prev) => [
      ...prev,
      {
        id: `conv-item-${Date.now()}-${prev.length}`,
        brand: projBrand,
        productName: '',
        invoiceName: '网络与安全设备',
        model: '',
        spec: '',
        unit: '套',
        qty: 1,
        unitPrice: 0,
        taxRate: 13,
        isStrategic: true,
      },
    ]);
  };

  const handleConfirmConvert = async () => {
    if (!convertTarget || !projName.trim() || converting) return;
    if (convertEstimatedAmount <= 0) {
      pushToast('请完善预估设备金额或预签总额', 'warning');
      return;
    }
    setConverting(true);
    try {
      const cleanedItems = convertItems.filter(
        (it) => it.productName.trim() || it.model.trim() || it.unitPrice > 0
      );
      const res = await convertLeadToProjectApi(convertTarget.id, {
        projectName: projName.trim(),
        customerName: convertTarget.customer,
        brand: projBrand,
        expectedAmount: convertEstimatedAmount,
        expectedSignDate: projSignDate,
        riskType: projRiskType,
        winStatus: '可控',
        items: cleanedItems,
        strategyPlan: convertTarget.comments[convertTarget.comments.length - 1] || '',
        operator: currentUser,
      });

      convertLeadInStore(convertTarget.id, {
        projectName: projName.trim(),
        brand: projBrand,
        expectedAmount: convertEstimatedAmount,
      });

      if (API_MODE === 'remote' && res.data) {
        setRemoteLeads((prev) =>
          prev
            ? prev.map((l) =>
                l.id === convertTarget.id
                  ? { ...l, status: '已转项目', linkedProjectCode: res.data.projectCode }
                  : l
              )
            : prev
        );
      }

      setConvertTarget(null);
    } finally {
      setConverting(false);
    }
  };

  const sourceChoices = useMemo(
    () => Array.from(new Set([...leadSources, ...leads.map((l) => l.source)])),
    [leadSources, leads]
  );

  return (
    <PageShell>
      <MetricBand cols={3}>
        <MetricTile
          label="公海待认领"
          value={pendingCount}
          unit="条"
          subLabel={`全部线索 ${leads.length} 条`}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="brand"
          onClick={() => setTab('pool')}
        />
        <MetricTile
          label="我的跟进中"
          value={myFollowingCount}
          unit="条"
          subLabel={`我的线索共 ${myLeads.length} 条`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          highlight
          onClick={() => {
            setTab('mine');
            setMineStatusFilter('跟进中');
          }}
        />
        <MetricTile
          label="线索转立项率"
          value={`${convRate}%`}
          unit={`已立项 ${convertedCount} 条`}
          icon={<UserPlus className="h-3.5 w-3.5" />}
          tone="amber"
          progress={convRate}
        />
      </MetricBand>

      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedTabs
          layoutId="leads-tab"
          value={tab}
          onChange={(v) => {
            setTab(v as 'pool' | 'mine');
            setMineStatusFilter('全部');
          }}
          options={[
            { value: 'pool', label: '公海待认领', count: pendingCount },
            { value: 'mine', label: '我的线索', count: myLeads.length },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          {tab === 'mine' && (
            <select
              aria-label="按线索状态筛选"
              value={mineStatusFilter}
              onChange={(e) => setMineStatusFilter(e.target.value as typeof mineStatusFilter)}
              className="oa-input h-8 w-auto py-1 text-xs"
            >
              <option value="全部">全部状态</option>
              <option value="跟进中">跟进中</option>
              <option value="已转项目">已转项目</option>
            </select>
          )}
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索客户、编码或备注"
            widthClass="w-48"
          />
          <select
            aria-label="按线索来源筛选"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            <option value="">全部来源</option>
            {sourceChoices.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => setCreateOpen(true)} className="oa-btn-brand h-8 px-3.5 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新增线索
          </button>
        </div>
      </FilterToolbar>

      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[860px] text-[13px]">
            <thead>
              <tr>
                <SortableTh
                  label="编码"
                  sortKey="code"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="pl-5 pr-3"
                />
                <th className="px-3 py-2.5">客户名称与最新跟进</th>
                <th className="whitespace-nowrap px-3 py-2.5">来源</th>
                <SortableTh
                  label="状态"
                  sortKey="status"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap px-3 py-2.5">负责人</th>
                <SortableTh
                  label={tab === 'pool' ? '入池日期' : '认领 / 创建日期'}
                  sortKey="createdAt"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <TableEmptyState
                  colSpan={7}
                  title={tab === 'pool' ? '公海暂无待认领线索' : '暂无匹配线索'}
                  onReset={
                    keyword || sourceFilter || mineStatusFilter !== '全部'
                      ? () => {
                          setKeyword('');
                          setSourceFilter('');
                          setMineStatusFilter('全部');
                        }
                      : undefined
                  }
                />
              ) : (
                filtered.map((item) => {
                  const latestNote = item.comments[item.comments.length - 1];
                  const isClaiming = Boolean(claimingIds[item.id]);
                  const existingCus = customers.find((c) => c.name === item.customer);

                  return (
                    <tr key={item.id} className="oa-row group">
                      <td className="whitespace-nowrap pl-5 pr-3 py-3">
                        <CodeChip value={item.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      </td>
                      <td className="max-w-[320px] px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                            {item.customer}
                          </span>
                          {existingCus && (
                            <span className="shrink-0 rounded-full bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D46B8]">
                              {existingCus.tier}
                            </span>
                          )}
                        </div>
                        {latestNote && (
                          <div className="mt-0.5 truncate text-[11px] text-slate-400" title={latestNote}>
                            {latestNote}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-inset ring-slate-200/80">
                          {item.source}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <StatusBadge value={item.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                        {item.owner !== '-' ? (
                          <AvatarChip name={item.owner} showName />
                        ) : (
                          <span className="text-slate-400">公海待认领</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-400">
                        {item.claimedAt && item.claimedAt !== '-' ? item.claimedAt : item.createdAt}
                      </td>
                      <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setCommentTargetId(item.id)}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs tabular-nums text-slate-500 transition hover:bg-[#EDF2F7] hover:text-slate-900"
                            title="查看与添加跟进评论"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            {item.comments.length}
                          </button>

                          {item.status === '待认领' ? (
                            <button
                              type="button"
                              disabled={isClaiming}
                              onClick={() => void handleClaimLead(item)}
                              className="inline-flex items-center gap-1 rounded-full bg-[#2356D8] px-3 py-1 text-xs font-medium text-white shadow-sm transition hover:bg-[#1B44B0] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {isClaiming && <Loader2 className="h-3 w-3 animate-spin" />}
                              <span>{isClaiming ? '认领中' : '认领'}</span>
                            </button>
                          ) : item.status === '跟进中' ? (
                            <ActionPill onClick={() => openConvertModal(item)}>转立项</ActionPill>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(
                                  `/application/sales/projectManage?q=${encodeURIComponent(
                                    item.linkedProjectCode || item.customer.slice(0, 6)
                                  )}`
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200 transition hover:bg-emerald-100"
                            >
                              <span>{item.linkedProjectCode || '查看项目'}</span>
                              <ArrowUpRight className="h-3 w-3" />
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
          total={tab === 'pool' ? pendingCount : myLeads.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '公海待认领', value: `${pendingCount} 条`, tone: 'brand' },
            { label: '已转立项', value: `${convertedCount} 条`, tone: 'emerald' },
          ]}
        />
      </DataTableCard>

      {/* 新增线索弹窗 */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新增公海线索"
        footer={
          <>
            <button type="button" onClick={() => setCreateOpen(false)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={!newCustomer.trim() || creatingLead}
              onClick={() => void handleCreateLead()}
              className="oa-btn-brand text-xs disabled:opacity-50"
            >
              {creatingLead ? '保存中...' : '保存入池'}
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">客户名称 *</label>
            <input
              value={newCustomer}
              onChange={(e) => setNewCustomer(e.target.value)}
              placeholder="输入客户全称"
              className="oa-input"
            />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">线索来源</label>
            <select value={newSource} onChange={(e) => setNewSource(e.target.value)} className="oa-input">
              {sourceChoices.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">初步需求说明</label>
            <textarea
              rows={3}
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="记录产品意向、预算量级或关键联系人"
              className="oa-input"
            />
          </div>
        </div>
      </Modal>

      {/* 跟进评论弹窗 */}
      <Modal
        open={Boolean(commentTarget)}
        onClose={() => setCommentTargetId(null)}
        title={`跟进记录 · ${commentTarget?.customer || ''}`}
        footerLeft={
          <span className="text-[11px] text-slate-400">
            共 <span className="font-semibold tabular-nums text-slate-600">{commentTarget?.comments.length || 0}</span> 条 · Ctrl+Enter 发送
          </span>
        }
        footer={
          <button
            type="button"
            disabled={!commentInput.trim() || submittingComment}
            onClick={() => void handleSubmitComment()}
            className="oa-btn-brand text-xs disabled:opacity-50"
          >
            {submittingComment ? '发送中...' : '发送跟进'}
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="max-h-60 divide-y divide-[#EDF2F7] overflow-y-auto pr-1">
            {commentTarget?.comments.length ? (
              commentTarget.comments.map((raw, idx) => {
                const parsed = parseCommentEntry(raw);
                return (
                  <div key={`${idx}-${raw.slice(0, 12)}`} className="py-2.5">
                    {parsed.author && (
                      <div className="mb-1 flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-slate-800">{parsed.author}</span>
                        <span className="tabular-nums text-slate-400">{parsed.date}</span>
                      </div>
                    )}
                    <div className="leading-relaxed text-slate-700">{parsed.body}</div>
                  </div>
                );
              })
            ) : (
              <div className="py-6 text-center text-slate-400">暂无跟进记录</div>
            )}
          </div>
          <textarea
            rows={3}
            value={commentInput}
            onChange={(e) => setCommentInput(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleSubmitComment();
              }
            }}
            placeholder="记录拜访进展、需求变化或下一步计划..."
            className="oa-input"
          />
        </div>
      </Modal>

      {/* 一键转正式立项弹窗（带入客户与预估产品设备信息） */}
      <Modal
        open={Boolean(convertTarget)}
        onClose={() => setConvertTarget(null)}
        title="转为正式销售项目"
        maxWidthClass="max-w-3xl"
        footerLeft={
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">预签总金额</span>
            <span className="text-sm font-bold tabular-nums text-[#2356D8]">
              ¥{convertEstimatedAmount.toLocaleString('zh-CN')}
            </span>
            <span className="text-[11px] tabular-nums text-slate-400">
              （¥{(convertEstimatedAmount / 10000).toFixed(2)}万）
            </span>
          </div>
        }
        footer={
          <>
            <button type="button" onClick={() => setConvertTarget(null)} className="oa-btn-ghost text-xs">
              取消
            </button>
            <button
              type="button"
              disabled={!projName.trim() || converting}
              onClick={() => void handleConfirmConvert()}
              className="oa-btn-brand text-xs disabled:opacity-50"
            >
              {converting ? '立项中...' : '确认立项'}
            </button>
          </>
        }
      >
        <div className="space-y-4 text-xs">
          {/* 带入客户信息概览条 */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-3">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#2356D8]">
                <Building2 className="h-3.5 w-3.5" />
              </span>
              <div>
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <span>{convertTarget?.customer}</span>
                  <span className="rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10.5px] font-medium text-slate-600">
                    {matchedConvertCustomer ? `${matchedConvertCustomer.tier} · 已有档案` : '新客户 · 立项自动建档'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  来源：{convertTarget?.source}
                  {matchedConvertCustomer ? ` · 归属销售：${matchedConvertCustomer.salesOwner}` : ''}
                </div>
              </div>
            </div>
            {isKnownVendor(projBrand) && <VendorLogo brand={projBrand} size="xs" variant="pill" />}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-slate-600">项目名称 *</label>
              <input value={projName} onChange={(e) => setProjName(e.target.value)} className="oa-input" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">主品牌</label>
              <select
                value={projBrand}
                onChange={(e) => {
                  const nextBrand = e.target.value;
                  setProjBrand(nextBrand);
                  setConvertItems((prev) =>
                    prev.map((it, idx) => (idx === 0 ? { ...it, brand: nextBrand } : it))
                  );
                }}
                className="oa-input"
              >
                {CONVERT_BRANDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-600">预计签约日</label>
              <input
                type="date"
                value={projSignDate}
                onChange={(e) => setProjSignDate(e.target.value)}
                className="oa-input tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-600">风险类型</label>
              <select
                value={projRiskType}
                onChange={(e) => setProjRiskType(e.target.value as ProjectRecord['riskType'])}
                className="oa-input"
              >
                {riskOptions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            {convertItems.length === 0 && (
              <div>
                <label className="mb-1 block font-medium text-slate-600">预签金额（元）</label>
                <input
                  type="number"
                  min={0}
                  value={manualFallbackAmount}
                  onChange={(e) => setManualFallbackAmount(e.target.value)}
                  className="oa-input tabular-nums"
                />
              </div>
            )}
          </div>

          {/* 预估设备清单（实时精确累加） */}
          <div className="border-t border-[#EDF2F7] pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Package className="h-3.5 w-3.5 text-[#0F8A5F]" />
                预估设备清单
              </span>
              <button type="button" onClick={addConvertItemRow} className="oa-btn-subtle h-7 px-2.5 text-[11px]">
                <Plus className="h-3 w-3" />
                新增设备行
              </button>
            </div>

            {convertItems.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-[#E2E8F0]">
                <table className="oa-table min-w-[540px] text-xs">
                  <thead>
                    <tr>
                      <th className="px-2 py-1.5">品牌</th>
                      <th className="px-2 py-1.5">产品名称</th>
                      <th className="px-2 py-1.5">型号</th>
                      <th className="w-16 px-2 py-1.5 text-right">数量</th>
                      <th className="w-28 px-2 py-1.5 text-right">单价(元)</th>
                      <th className="w-24 px-2 py-1.5 text-right">小计(元)</th>
                      <th className="w-8 px-1 py-1.5" />
                    </tr>
                  </thead>
                  <tbody>
                    {convertItems.map((it) => {
                      const rowSub = calculateEquipmentTotal([it]);
                      return (
                        <tr key={it.id} className="oa-row">
                          <td className="px-2 py-1.5">
                            <input
                              value={it.brand}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, brand: e.target.value } : x))
                                )
                              }
                              className="oa-input h-7 px-2 py-0 text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              value={it.productName}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, productName: e.target.value } : x))
                                )
                              }
                              placeholder="设备名称"
                              className="oa-input h-7 px-2 py-0 text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              value={it.model}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) => (x.id === it.id ? { ...x, model: e.target.value } : x))
                                )
                              }
                              placeholder="规格型号"
                              className="oa-input h-7 px-2 py-0 text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={1}
                              value={it.qty}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) =>
                                    x.id === it.id ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x
                                  )
                                )
                              }
                              className="oa-input h-7 px-2 py-0 text-right text-xs tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={it.unitPrice}
                              onChange={(e) =>
                                setConvertItems((prev) =>
                                  prev.map((x) =>
                                    x.id === it.id
                                      ? { ...x, unitPrice: Math.max(0, Number(e.target.value) || 0) }
                                      : x
                                  )
                                )
                              }
                              className="oa-input h-7 px-2 py-0 text-right text-xs tabular-nums"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900">
                            {rowSub.toLocaleString('zh-CN')}
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => setConvertItems((prev) => prev.filter((x) => x.id !== it.id))}
                              className="text-slate-400 transition hover:text-[#DC2626]"
                              title="删除设备行"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-3 text-center text-[11px] text-slate-400">
                暂无设备行，将使用上方预签金额立项
              </div>
            )}
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
