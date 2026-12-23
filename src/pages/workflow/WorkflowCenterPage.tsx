import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCheck,
  Clock,
  FileCheck2,
  Filter,
  GitPullRequestArrow,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useOAStore } from '@/store/OAStoreContext';
import { StatusBadge } from '@/components/common/StatusBadge';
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
  AmountCell,
  CodeChip,
  DensityToggle,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  rowPadY,
  type SortState,
  type TableDensity,
} from '@/components/ui/TableKit';

export type WorkflowViewMode =
  | 'todo'
  | 'unread'
  | 'finished'
  | 'read'
  | 'mine'
  | 'delegation'
  | 'query-instance'
  | 'query-task';

interface WorkflowCenterPageProps {
  mode: WorkflowViewMode;
}

const VIEW_TITLE: Record<WorkflowViewMode, string> = {
  todo: '我的待办',
  unread: '我的待阅',
  finished: '我的已办',
  read: '我的已阅',
  mine: '我的流程',
  delegation: '流程委托',
  'query-instance': '流程实例查询',
  'query-task': '任务查询',
};

export const WorkflowCenterPage: React.FC<WorkflowCenterPageProps> = ({ mode }) => {
  const navigate = useNavigate();
  const {
    tasks,
    delegations,
    openTaskDetail,
    markUnreadAsRead,
    batchApproveTasks,
    urgeTask,
    withdrawTask,
    hasPermission,
    addDelegation,
    deleteDelegation,
    pushToast,
    user,
  } = useOAStore();
  const canBatchApprove = hasPermission('workflow:batchApprove');
  const showSelectionCol = mode === 'unread' || (mode === 'todo' && canBatchApprove);

  const [subFilter, setSubFilter] = useState('全部');
  const [keyword, setKeyword] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [filterTemplate, setFilterTemplate] = useState('');
  const [filterInitiator, setFilterInitiator] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sortState, setSortState] = useState<SortState | null>(null);
  const [density, setDensity] = useState<TableDensity>('comfortable');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [delModalOpen, setDelModalOpen] = useState(false);
  const [delDelegatee, setDelDelegatee] = useState('周明辉');
  const [delType, setDelType] = useState<'流程审批委托' | '全权代理委托' | '指定模板委托'>('指定模板委托');
  const [delStart, setDelStart] = useState('2026-12-23');
  const [delEnd, setDelEnd] = useState('2026-12-31');
  const [delScope, setDelScope] = useState('费用报销、销售合同、采购合同');

  const baseTasks = useMemo(() => {
    switch (mode) {
      case 'todo':
        return tasks.filter((t) => !t.isUnread && !t.isRead && t.result === '待处理');
      case 'unread':
        return tasks.filter((t) => t.isUnread);
      case 'finished':
        return tasks.filter((t) => !t.isUnread && !t.isRead && t.result !== '待处理');
      case 'read':
        return tasks.filter((t) => t.isRead);
      case 'mine':
        return tasks.filter((t) => t.isMyInitiated || t.initiator === (user?.name || '向望俊'));
      case 'query-instance':
      case 'query-task':
        return tasks;
      default:
        return [];
    }
  }, [tasks, mode, user]);

  const tabOptions = useMemo(() => {
    if (mode === 'todo') return ['全部', '系统转办', '已超时'];
    if (mode === 'mine') return ['全部', '进行中', '已完成', '已作废'];
    if (mode === 'query-instance') return ['全部', '进行中', '已完成', '已作废', '流程异常'];
    if (mode === 'query-task') return ['全部', '未打开', '处理中', '已完成', '被取消'];
    return [];
  }, [mode]);

  const filteredTasks = useMemo(() => {
    const list = baseTasks.filter((t) => {
      if (subFilter !== '全部') {
        if (mode === 'todo') {
          if (subFilter === '系统转办' && t.source !== '系统转办') return false;
          if (subFilter === '已超时' && !t.isOverdue) return false;
        } else if (mode === 'mine' || mode === 'query-instance') {
          if (t.workflowStatus !== subFilter) return false;
        } else if (mode === 'query-task') {
          if (t.taskState !== subFilter) return false;
        }
      }
      if (keyword.trim()) {
        const kw = keyword.trim().toLowerCase();
        const hit =
          t.title.toLowerCase().includes(kw) ||
          t.docNo.toLowerCase().includes(kw) ||
          t.templateName.toLowerCase().includes(kw) ||
          t.initiator.toLowerCase().includes(kw);
        if (!hit) return false;
      }
      if (filterTemplate && t.templateName !== filterTemplate) return false;
      if (filterInitiator && !t.initiator.includes(filterInitiator)) return false;
      return true;
    });
    if (!sortState) return list;
    const { key, dir } = sortState;
    return [...list].sort((a, b) => {
      if (key === 'amount') {
        const av = a.summaryAmount || 0;
        const bv = b.summaryAmount || 0;
        return dir === 'asc' ? av - bv : bv - av;
      }
      const av = String(a[key as keyof typeof a] ?? '');
      const bv = String(b[key as keyof typeof b] ?? '');
      return dir === 'asc' ? av.localeCompare(bv, 'zh-CN') : bv.localeCompare(av, 'zh-CN');
    });
  }, [baseTasks, subFilter, mode, keyword, filterTemplate, filterInitiator, sortState]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedTasks = useMemo(
    () => filteredTasks.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredTasks, safePage, pageSize]
  );
  const cellPy = rowPadY(density);

  const templatesInData = useMemo(
    () => Array.from(new Set(tasks.map((t) => t.templateName))),
    [tasks]
  );

  const summary = useMemo(() => {
    const overdueCount = filteredTasks.filter((t) => t.isOverdue).length;
    const totalAmount = filteredTasks.reduce((sum, t) => sum + (t.summaryAmount || 0), 0);
    const doneCount = filteredTasks.filter((t) => t.workflowStatus === '已完成' || t.result === '同意').length;
    return { overdueCount, totalAmount, doneCount };
  }, [filteredTasks]);

  // 流程委托视图
  if (mode === 'delegation') {
    return (
      <PageShell>
        <MetricBand cols={3}>
          <MetricTile
            label="委托规则总数"
            value={delegations.length}
            unit="条"
            icon={<GitPullRequestArrow className="h-3.5 w-3.5" />}
            tone="brand"
          />
          <MetricTile
            label="生效中规则"
            value={delegations.filter((d) => d.status === '生效中').length}
            unit="条"
            icon={<FileCheck2 className="h-3.5 w-3.5" />}
            tone="emerald"
            highlight
          />
          <MetricTile
            label="规则生效占比"
            value={`${delegations.length ? Math.round((delegations.filter((d) => d.status === '生效中').length / delegations.length) * 100) : 0}%`}
            icon={<Clock className="h-3.5 w-3.5" />}
            tone="amber"
            progress={delegations.length ? Math.round((delegations.filter((d) => d.status === '生效中').length / delegations.length) * 100) : 0}
          />
        </MetricBand>

        <FilterToolbar className="flex items-center justify-between gap-2.5">
          <span className="text-xs font-medium tabular-nums text-slate-500">共 {delegations.length} 条委托规则</span>
          <button
            type="button"
            onClick={() => setDelModalOpen(true)}
            className="oa-btn-primary h-8 px-3.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新增委托
          </button>
        </FilterToolbar>

        <DataTableCard>
          <div className="overflow-x-auto">
            <table className="oa-table text-[13px]">
              <thead>
                <tr>
                  <th className="pl-5 pr-3 py-2.5">委托人</th>
                  <th className="px-4 py-2.5">被委托人</th>
                  <th className="px-4 py-2.5">委托类型</th>
                  <th className="px-4 py-2.5">受托期限</th>
                  <th className="px-4 py-2.5">适用范围</th>
                  <th className="px-4 py-2.5">状态</th>
                  <th className="pl-3 pr-5 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {delegations.map((d) => (
                  <tr key={d.id} className="oa-row group">
                    <td className="pl-5 pr-3 py-3"><AvatarChip name={d.delegator} showName /></td>
                    <td className="px-4 py-3 font-semibold text-[#1D46B8]">{d.delegatee}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{d.type}</td>
                    <td className="px-4 py-3 text-xs tabular-nums text-slate-500">
                      {d.startDate} ~ {d.endDate}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{d.scope}</td>
                    <td className="px-4 py-3"><StatusBadge value={d.status} /></td>
                    <td className="pl-3 pr-5 py-3 text-right">
                      <ActionPill variant="danger" onClick={() => deleteDelegation(d.id)}>
                        <Trash2 className="h-3 w-3" />
                        删除
                      </ActionPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TableFooter
            total={delegations.length}
            summaryMetrics={[
              {
                label: '生效中',
                value: `${delegations.filter((d) => d.status === '生效中').length} 条`,
                tone: 'emerald',
              },
            ]}
          />
        </DataTableCard>

        <Modal
          open={delModalOpen}
          onClose={() => setDelModalOpen(false)}
          title="新增流程委托"
          footer={
            <>
              <button type="button" onClick={() => setDelModalOpen(false)} className="oa-btn-ghost text-xs">
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  addDelegation({
                    delegator: user?.name || '向望俊',
                    delegatee: delDelegatee,
                    type: delType,
                    startDate: delStart,
                    endDate: delEnd,
                    status: '生效中',
                    scope: delScope,
                  });
                  setDelModalOpen(false);
                }}
                className="oa-btn-primary text-xs"
              >
                保存
              </button>
            </>
          }
        >
          <div className="space-y-3.5 text-xs">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">被委托人</label>
              <select
                value={delDelegatee}
                onChange={(e) => setDelDelegatee(e.target.value)}
                className="oa-input"
              >
                <option>周明辉</option>
                <option>林婉晴</option>
                <option>陈志远</option>
                <option>孙晓梅</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">委托类型</label>
              <select
                value={delType}
                onChange={(e) => setDelType(e.target.value as typeof delType)}
                className="oa-input"
              >
                <option value="指定模板委托">指定模板委托</option>
                <option value="流程审批委托">流程审批委托</option>
                <option value="全权代理委托">全权代理委托</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">开始日期</label>
                <input type="date" value={delStart} onChange={(e) => setDelStart(e.target.value)} className="oa-input" />
              </div>
              <div>
                <label className="mb-1.5 block font-medium text-slate-600">结束日期</label>
                <input type="date" value={delEnd} onChange={(e) => setDelEnd(e.target.value)} className="oa-input" />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">适用范围</label>
              <input value={delScope} onChange={(e) => setDelScope(e.target.value)} className="oa-input" />
            </div>
          </div>
        </Modal>
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* 流程概览指标带 */}
      <MetricBand cols={3}>
        <MetricTile
          label={`当前${VIEW_TITLE[mode]}`}
          value={filteredTasks.length}
          unit={`共 ${baseTasks.length} 条`}
          icon={<GitPullRequestArrow className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label={summary.totalAmount > 0 ? '涉及审批金额' : '已办结 / 通过'}
          value={summary.totalAmount > 0 ? `¥${(summary.totalAmount / 10000).toFixed(1)}` : summary.doneCount}
          unit={summary.totalAmount > 0 ? '万元' : '条'}
          icon={<Wallet className="h-3.5 w-3.5" />}
          tone="emerald"
          highlight
        />
        <MetricTile
          label={mode === 'todo' ? '超期提醒单据' : '筛选覆盖占比'}
          value={
            mode === 'todo'
              ? summary.overdueCount
              : `${baseTasks.length ? Math.round((filteredTasks.length / baseTasks.length) * 100) : 0}%`
          }
          unit={mode === 'todo' ? '项需优先处理' : undefined}
          icon={mode === 'todo' ? <AlertTriangle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
          tone={mode === 'todo' && summary.overdueCount > 0 ? 'rose' : 'amber'}
          progress={
            mode === 'todo'
              ? filteredTasks.length
                ? Math.round(((filteredTasks.length - summary.overdueCount) / filteredTasks.length) * 100)
                : 100
              : baseTasks.length
              ? Math.round((filteredTasks.length / baseTasks.length) * 100)
              : 0
          }
        />
      </MetricBand>

      {/* 分段过滤与搜索控制带 */}
      <FilterToolbar className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {tabOptions.length > 0 && (
              <SegmentedTabs
                layoutId={`wf-subtab-${mode}`}
                value={subFilter}
                onChange={setSubFilter}
                options={tabOptions.map((tab) => ({ value: tab, label: tab }))}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <SearchPillInput
              value={keyword}
              onChange={(v) => {
                setKeyword(v);
                setPage(1);
              }}
              placeholder="搜索标题、单号或发起人"
              widthClass="w-56"
            />
            <DensityToggle value={density} onChange={setDensity} />
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition ${
                showAdvanced || filterTemplate || filterInitiator
                  ? 'border-[#2356D8] bg-[#2356D8] text-white shadow-sm'
                  : 'border-[#D8E0EB] bg-[#F8FAFC] text-slate-700 hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#1D46B8]'
              }`}
            >
              <Filter className="h-3 w-3" />
              筛选
            </button>
            {mode === 'todo' && canBatchApprove && selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    batchApproveTasks(selectedIds, '同意');
                    setSelectedIds([]);
                  }}
                  className="oa-btn-subtle h-8 px-3 text-xs"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  批量同意 ({selectedIds.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    batchApproveTasks(selectedIds, '转办', '周明辉');
                    setSelectedIds([]);
                  }}
                  className="oa-btn-ghost h-8 px-3 text-xs"
                >
                  批量转办
                </button>
              </>
            )}
            {mode === 'unread' && filteredTasks.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const targets = selectedIds.length ? selectedIds : filteredTasks.map((t) => t.id);
                  markUnreadAsRead(targets);
                  setSelectedIds([]);
                }}
                className="oa-btn-ghost h-8 text-xs"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                {selectedIds.length ? `已阅 (${selectedIds.length})` : '全部已阅'}
              </button>
            )}
            <button
              type="button"
              onClick={() => pushToast('已刷新', 'info')}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-[#D8E0EB] bg-[#F8FAFC] text-slate-600 transition hover:border-[#C7D8FE] hover:bg-[#EEF3FF] hover:text-[#2356D8]"
              title="刷新"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/workflow-center/start-workflow')}
              className="oa-btn-primary h-8 px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              发起流程
            </button>
          </div>
        </div>

        {(filterTemplate || filterInitiator) && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {filterTemplate && (
              <span className="ax-filter-chip">
                <span className="text-[#2356D8]/70">模板:</span>
                <span>{filterTemplate}</span>
                <button
                  type="button"
                  onClick={() => setFilterTemplate('')}
                  className="rounded-full p-0.5 text-[#2356D8]/70 hover:bg-[#2356D8]/10 hover:text-[#2356D8]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {filterInitiator && (
              <span className="ax-filter-chip">
                <span className="text-[#2356D8]/70">发起人:</span>
                <span>{filterInitiator}</span>
                <button
                  type="button"
                  onClick={() => setFilterInitiator('')}
                  className="rounded-full p-0.5 text-[#2356D8]/70 hover:bg-[#2356D8]/10 hover:text-[#2356D8]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
          </div>
        )}
      </FilterToolbar>

      {/* 按需展开的二级筛选 */}
      <AnimatePresence initial={false}>
        {showAdvanced && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden border-b border-[#E2E8F0] bg-[#F3F6FA]/70"
          >
            <div className="grid grid-cols-1 gap-3 px-6 py-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">流程模板</label>
                <select
                  value={filterTemplate}
                  onChange={(e) => setFilterTemplate(e.target.value)}
                  className="oa-input h-8 py-1 text-xs"
                >
                  <option value="">全部</option>
                  {templatesInData.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">发起人</label>
                <input
                  value={filterInitiator}
                  onChange={(e) => setFilterInitiator(e.target.value)}
                  placeholder="姓名"
                  className="oa-input h-8 py-1 text-xs"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => {
                    setFilterTemplate('');
                    setFilterInitiator('');
                    setKeyword('');
                    setSubFilter('全部');
                  }}
                  className="oa-btn-ghost h-8 text-xs"
                >
                  重置
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 商业化浮卡流程审批表 */}
      <DataTableCard>
        <div className="overflow-x-auto">
          <table className="oa-table min-w-[880px] text-[13px]">
            <thead>
              <tr>
                {showSelectionCol && (
                  <th className="w-10 pl-5 pr-2 py-2.5">
                    <input
                      type="checkbox"
                      checked={pagedTasks.length > 0 && pagedTasks.every((t) => selectedIds.includes(t.id))}
                      onChange={() => {
                        const pageIds = pagedTasks.map((t) => t.id);
                        const allOnPage = pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));
                        setSelectedIds(allOnPage ? [] : pageIds);
                      }}
                      className="rounded border-[#CBD5E1]"
                    />
                  </th>
                )}
                <SortableTh
                  label="流程标题"
                  sortKey="amount"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className={showSelectionCol ? 'px-3' : 'pl-5 pr-3'}
                />
                <SortableTh
                  label="模板"
                  sortKey="templateName"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <SortableTh
                  label="单据号"
                  sortKey="docNo"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap px-3 py-2.5">
                  {mode === 'unread' || mode === 'read' ? '来源' : '当前节点'}
                </th>
                <th className="whitespace-nowrap px-3 py-2.5">
                  {mode === 'finished' ? '结果' : '停留 / 状态'}
                </th>
                <SortableTh
                  label="发起人"
                  sortKey="initiator"
                  sortState={sortState}
                  onSort={(k) => setSortState((p) => cycleSort(p, k))}
                  className="px-3"
                />
                <th className="whitespace-nowrap pl-3 pr-5 py-2.5 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {pagedTasks.length === 0 ? (
                <TableEmptyState
                  colSpan={8}
                  title="暂无匹配流程数据"
                  onReset={
                    subFilter !== '全部' || keyword || filterTemplate || filterInitiator
                      ? () => {
                          setSubFilter('全部');
                          setKeyword('');
                          setFilterTemplate('');
                          setFilterInitiator('');
                        }
                      : undefined
                  }
                />
              ) : (
                pagedTasks.map((task) => {
                  const highlightOverdue = mode === 'todo' && task.isOverdue;
                  const selected = selectedIds.includes(task.id);
                  return (
                    <tr
                      key={task.id}
                      onClick={() => openTaskDetail(task)}
                      className={`group cursor-pointer ${
                        selected ? 'oa-row-selected' : highlightOverdue ? 'oa-row-danger' : 'oa-row'
                      }`}
                    >
                      {showSelectionCol && (
                        <td className={`pl-5 pr-2 ${cellPy}`} onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() =>
                              setSelectedIds((prev) =>
                                prev.includes(task.id)
                                  ? prev.filter((id) => id !== task.id)
                                  : [...prev, task.id]
                              )
                            }
                            className="rounded border-[#CBD5E1]"
                          />
                        </td>
                      )}
                      <td className={`max-w-[340px] ${showSelectionCol ? 'px-3' : 'pl-5 pr-3'} ${cellPy}`}>
                        <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">
                          {task.title}
                        </div>
                        {task.summaryAmount !== undefined && (
                          <div className="mt-0.5 text-[11px]">
                            <AmountCell value={task.summaryAmount} tone="brand" />
                          </div>
                        )}
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy} text-xs text-slate-600`}>
                        {task.templateName}
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy}`}>
                        <CodeChip value={task.docNo} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy} text-xs text-slate-600`}>
                        {mode === 'unread' || mode === 'read' ? task.source || '传阅' : task.currentNode}
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy}`}>
                        {mode === 'finished' ? (
                          <StatusBadge value={task.result} />
                        ) : mode === 'mine' || mode === 'query-instance' ? (
                          <StatusBadge value={task.workflowStatus} />
                        ) : mode === 'query-task' ? (
                          <StatusBadge value={task.taskState} />
                        ) : task.isOverdue ? (
                          <StatusBadge value="已超时" />
                        ) : (
                          <span className="text-xs tabular-nums text-slate-500">{task.stayDuration}</span>
                        )}
                      </td>
                      <td className={`whitespace-nowrap px-3 ${cellPy}`}>
                        <div className="inline-flex items-center gap-2">
                          <AvatarChip name={task.initiator} />
                          <div>
                            <div className="text-xs font-medium text-slate-900">{task.initiator}</div>
                            <div className="text-[11px] text-slate-400">{task.initiatorOrg}</div>
                          </div>
                        </div>
                      </td>
                      <td
                        className={`whitespace-nowrap pl-3 pr-5 ${cellPy} text-right`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {mode === 'mine' && task.workflowStatus === '进行中' && (
                            <>
                              <ActionPill onClick={() => urgeTask(task.id)}>催办</ActionPill>
                              <ActionPill variant="danger" onClick={() => withdrawTask(task.id)}>
                                撤回
                              </ActionPill>
                            </>
                          )}
                          <ActionPill onClick={() => openTaskDetail(task)}>
                            {mode === 'todo' ? '审批' : '查看'}
                          </ActionPill>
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
          total={baseTasks.length}
          filteredTotal={filteredTasks.length}
          selectedCount={selectedIds.length}
          summaryMetrics={[
            ...(summary.totalAmount > 0
              ? [{ label: '涉及金额', value: `¥${summary.totalAmount.toLocaleString('zh-CN')}`, tone: 'brand' as const }]
              : []),
            ...(mode === 'todo' && summary.overdueCount > 0
              ? [{ label: '超时提醒', value: `${summary.overdueCount} 项`, tone: 'rose' as const }]
              : []),
          ]}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setPage(1);
          }}
        />
      </DataTableCard>
    </PageShell>
  );
};
