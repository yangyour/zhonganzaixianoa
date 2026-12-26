import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, CheckCircle2, MessageSquare, Plus, Sparkles, UserPlus } from 'lucide-react';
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
  CodeChip,
  SortableTh,
  TableEmptyState,
  TableFooter,
  cycleSort,
  type SortState,
} from '@/components/ui/TableKit';
import { useOAStore } from '@/store/OAStoreContext';
import type { LeadItem } from '@/types/oa';

export const SalesLeadsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    user,
    visibleLeads: leads,
    methodologyConfig,
    addLead,
    claimLead,
    commentLead,
    convertLeadToProject,
    pushToast,
  } = useOAStore();
  const leadSources = methodologyConfig.options.customerSources;
  const [tab, setTab] = useState<'pool' | 'mine'>('pool');
  const [keyword, setKeyword] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newCustomer, setNewCustomer] = useState('');
  const [newSource, setNewSource] = useState(leadSources[0] || '原厂生态协同');
  const [newNote, setNewNote] = useState('');
  const [commentTargetId, setCommentTargetId] = useState<string | null>(null);
  const [commentInput, setCommentInput] = useState('');
  const [convertTarget, setConvertTarget] = useState<LeadItem | null>(null);
  const [projName, setProjName] = useState('');
  const [projBrand, setProjBrand] = useState<'华为' | '深信服' | 'IPG' | '文亭'>('华为');
  const [projAmount, setProjAmount] = useState('680000');
  const [sortState, setSortState] = useState<SortState | null>(null);

  const commentTarget = useMemo(
    () => leads.find((l) => l.id === commentTargetId) || null,
    [leads, commentTargetId]
  );

  const filtered = useMemo(() => {
    const base = leads.filter((l) => {
      if (tab === 'mine' && l.owner !== (user?.name || '向望俊')) return false;
      if (keyword && !l.customer.toLowerCase().includes(keyword.toLowerCase()) && !l.code.toLowerCase().includes(keyword.toLowerCase())) {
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
  }, [leads, tab, keyword, sourceFilter, user, sortState]);

  const pendingCount = leads.filter((l) => l.status === '待认领').length;
  const convertedCount = leads.filter((l) => l.status === '已转项目').length;
  const convRate = leads.length ? Math.round((convertedCount / leads.length) * 100) : 0;

  return (
    <PageShell>
      <MetricBand cols={3}>
        <MetricTile
          label="线索池总量"
          value={leads.length}
          unit={`待认领 ${pendingCount} 条`}
          icon={<Sparkles className="h-3.5 w-3.5" />}
          tone="brand"
        />
        <MetricTile
          label="跟进与已转立项"
          value={leads.length - pendingCount}
          unit={`已立项 ${convertedCount} 条`}
          icon={<CheckCircle2 className="h-3.5 w-3.5" />}
          tone="emerald"
          highlight
        />
        <MetricTile
          label="线索转立项率"
          value={`${convRate}%`}
          icon={<UserPlus className="h-3.5 w-3.5" />}
          tone="amber"
          progress={convRate}
        />
      </MetricBand>

      <FilterToolbar className="flex flex-wrap items-center justify-between gap-2.5">
        <SegmentedTabs
          layoutId="leads-tab"
          value={tab}
          onChange={(v) => setTab(v as 'pool' | 'mine')}
          options={[
            { value: 'pool', label: '线索池', count: leads.length },
            { value: 'mine', label: '我的线索', count: leads.filter((l) => l.owner === (user?.name || '向望俊')).length },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <SearchPillInput
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索客户或编码"
            widthClass="w-48"
          />
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="oa-input h-8 w-auto py-1 text-xs"
          >
            <option value="">全部来源</option>
            {Array.from(new Set([...leadSources, ...leads.map((l) => l.source)])).map((s) => (
              <option key={s} value={s}>{s}</option>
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
          <table className="oa-table min-w-[840px] text-[13px]">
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
                  label="创建日期"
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
                  title="暂无匹配线索"
                  onReset={
                    keyword || sourceFilter
                      ? () => {
                          setKeyword('');
                          setSourceFilter('');
                        }
                      : undefined
                  }
                />
              ) : (
                filtered.map((item) => {
                  const latestNote = item.comments[item.comments.length - 1];
                  return (
                    <tr key={item.id} className="oa-row group">
                      <td className="whitespace-nowrap pl-5 pr-3 py-3">
                        <CodeChip value={item.code} onCopied={(v) => pushToast(`已复制 ${v}`, 'info')} />
                      </td>
                      <td className="max-w-[300px] px-3 py-3">
                        <div className="truncate font-semibold text-slate-900 group-hover:text-[#2356D8]">{item.customer}</div>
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
                      <td className="whitespace-nowrap px-3 py-3"><StatusBadge value={item.status} /></td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                        {item.owner !== '-' ? <AvatarChip name={item.owner} showName /> : <span className="text-slate-300">待分配</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-400">{item.createdAt}</td>
                      <td className="whitespace-nowrap pl-3 pr-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setCommentTargetId(item.id)}
                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-slate-500 transition hover:bg-[#EDF2F7] hover:text-slate-900"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            {item.comments.length}
                          </button>
                          {item.status === '待认领' ? (
                            <button
                              type="button"
                              onClick={() => claimLead(item.id)}
                              className="rounded-full bg-[#2356D8] px-3 py-1 text-xs font-medium text-white shadow-sm transition hover:bg-[#1B44B0]"
                            >
                              认领
                            </button>
                          ) : item.status === '跟进中' ? (
                            <ActionPill
                              onClick={() => {
                                setConvertTarget(item);
                                setProjName(`${item.customer.slice(0, 8)}网络与安全建设`);
                              }}
                            >
                              转立项
                            </ActionPill>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/application/sales/projectManage?q=${encodeURIComponent(item.customer.slice(0, 6))}`)
                              }
                              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F8A5F] ring-1 ring-inset ring-emerald-200 transition hover:bg-emerald-100"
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
          total={leads.length}
          filteredTotal={filtered.length}
          summaryMetrics={[
            { label: '待认领', value: `${pendingCount} 条`, tone: 'brand' },
            { label: '已转立项', value: `${convertedCount} 条`, tone: 'emerald' },
          ]}
        />
      </DataTableCard>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="新增线索"
        footer={
          <button
            type="button"
            onClick={() => {
              if (!newCustomer.trim()) return;
              addLead(newCustomer.trim(), newSource, newNote);
              setNewCustomer('');
              setNewNote('');
              setCreateOpen(false);
            }}
            className="oa-btn-brand text-xs"
          >
            保存
          </button>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">客户名称 *</label>
            <input value={newCustomer} onChange={(e) => setNewCustomer(e.target.value)} className="oa-input" />
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">线索来源</label>
            <select value={newSource} onChange={(e) => setNewSource(e.target.value)} className="oa-input">
              {leadSources.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">初步需求说明</label>
            <textarea
              rows={2}
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="选填客户痛点、预算规模或关键联系人"
              className="oa-input"
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(commentTarget)}
        onClose={() => setCommentTargetId(null)}
        title={`跟进记录 · ${commentTarget?.customer || ''}`}
        footer={
          <button
            type="button"
            onClick={() => {
              if (!commentTarget || !commentInput.trim()) return;
              commentLead(commentTarget.id, commentInput);
              setCommentInput('');
              pushToast('跟进记录已持久化保存', 'success');
            }}
            className="oa-btn-brand text-xs"
          >
            发送
          </button>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="divide-y divide-[#EDF2F7]">
            {commentTarget?.comments.length ? (
              commentTarget.comments.map((c, idx) => (
                <div key={idx} className="py-2.5 text-slate-700">{c}</div>
              ))
            ) : (
              <div className="py-4 text-center text-slate-400">暂无跟进记录</div>
            )}
          </div>
          <textarea
            rows={3}
            value={commentInput}
            onChange={(e) => setCommentInput(e.target.value)}
            placeholder="写下跟进说明..."
            className="oa-input"
          />
        </div>
      </Modal>

      {/* 线索转立项弹窗（自动写入项目看板、客户档案与实时大屏） */}
      <Modal
        open={Boolean(convertTarget)}
        onClose={() => setConvertTarget(null)}
        title="转为销售项目"
        subtitle={convertTarget?.customer}
        footer={
          <button
            type="button"
            onClick={() => {
              if (!convertTarget || !projName.trim()) return;
              convertLeadToProject(convertTarget.id, {
                projectName: projName.trim(),
                brand: projBrand,
                expectedAmount: Number(projAmount) || 500000,
              });
              setConvertTarget(null);
            }}
            className="oa-btn-brand text-xs"
          >
            确认立项
          </button>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div>
            <label className="mb-1.5 block font-medium text-slate-600">项目名称 *</label>
            <input value={projName} onChange={(e) => setProjName(e.target.value)} className="oa-input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">主要品牌</label>
              <select
                value={projBrand}
                onChange={(e) => setProjBrand(e.target.value as typeof projBrand)}
                className="oa-input"
              >
                <option>华为</option>
                <option>深信服</option>
                <option>IPG</option>
                <option>文亭</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block font-medium text-slate-600">预签金额（元）</label>
              <input
                type="number"
                value={projAmount}
                onChange={(e) => setProjAmount(e.target.value)}
                className="oa-input tabular-nums"
              />
            </div>
          </div>
        </div>
      </Modal>
    </PageShell>
  );
};
