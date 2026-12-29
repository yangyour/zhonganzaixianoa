import React, { useEffect, useMemo, useState } from 'react';
import { Popconfirm } from 'antd';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { AvatarChip, DataTableCard, ProgressBar, TableSkeletonRows } from '@/components/ui/StripeKit';
import { TableEmptyState } from '@/components/ui/TableKit';
import {
  deleteCustomTargetProductLine,
  getCustomTargetTree,
  reorderCustomTargetProductLines,
  saveCustomTargetProductLine,
  saveCustomTargetRow,
  type CustomTargetProductLine,
  type CustomTargetTreeData,
  type TargetTreeNode,
} from '@/services/api/analyticsKpi.api';
import { useOAStore } from '@/store/OAStoreContext';

interface CustomTargetTreePanelProps {
  year: number;
  deptFilter?: string;
  canManage?: boolean;
  configModalOpen: boolean;
  onCloseConfigModal: () => void;
  onSummaryChange?: (summary: { totalTarget: number; totalActual: number; totalGap: number; completionPct: number }) => void;
}

const fmtWan = (v: number) =>
  v.toLocaleString('zh-CN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const CustomTargetTreePanel: React.FC<CustomTargetTreePanelProps> = ({
  year,
  deptFilter,
  canManage = true,
  configModalOpen,
  onCloseConfigModal,
  onSummaryChange,
}) => {
  const { pushToast } = useOAStore();
  const [treeData, setTreeData] = useState<CustomTargetTreeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({
    'org:za-dist': true,
    'dept:sales-1': true,
    'team:sz-a': true,
    'dept:sales-2': true,
  });
  const [metricView, setMetricView] = useState<'compare' | 'gap'>('compare');
  const [editingCell, setEditingCell] = useState<{ nodeId: string; code: string; value: string } | null>(null);
  const [savingCell, setSavingCell] = useState(false);
  const [reloadSeq, setReloadSeq] = useState(0);

  // 自定义产品线配置弹窗状态
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const effectiveDeptId = deptFilter && deptFilter !== '全部部门' ? deptFilter : undefined;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void getCustomTargetTree(
      { year, deptId: effectiveDeptId },
      controller.signal
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setTreeData(res.data);
          const root = res.data.roots?.[0];
          if (root) setExpandedIds((prev) => prev[root.id] === undefined ? { ...prev, [root.id]: true } : prev);
          if (root && onSummaryChange) {
            onSummaryChange({
              totalTarget: root.totalTarget,
              totalActual: root.totalActual,
              totalGap: root.totalGap,
              completionPct: root.completionPct,
            });
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) pushToast('目标加载失败', 'error');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [year, effectiveDeptId, reloadSeq]);

  const enabledLines = useMemo(
    () => (treeData?.lines || []).filter((l) => l.enabled),
    [treeData]
  );

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAll = (expand: boolean) => {
    const next: Record<string, boolean> = {};
    const walk = (nodes: TargetTreeNode[]) => {
      nodes.forEach((n) => {
        if (n.children && n.children.length > 0) {
          next[n.id] = expand ? true : n.level === 'org';
          walk(n.children);
        }
      });
    };
    if (treeData?.roots) walk(treeData.roots);
    setExpandedIds(next);
  };

  const commitInlineEdit = async () => {
    if (!canManage || !editingCell || savingCell) return;
    const val = editingCell.value.trim() ? Number(editingCell.value) : NaN;
    if (!Number.isFinite(val) || val < 0) {
      pushToast('请输入非负目标金额', 'warning');
      return;
    }
    setSavingCell(true);
    try {
      const res = await saveCustomTargetRow({
        year,
        nodeId: editingCell.nodeId,
        deptId: effectiveDeptId,
        lineTargets: { [editingCell.code]: val },
      });
      setTreeData(res.data);
      const root = res.data.roots?.[0];
      if (root && onSummaryChange) {
        onSummaryChange({
          totalTarget: root.totalTarget,
          totalActual: root.totalActual,
          totalGap: root.totalGap,
          completionPct: root.completionPct,
        });
      }
      setEditingCell(null);
      pushToast('目标额已保存', 'success');
    } catch {
      pushToast('目标保存失败，请重试', 'error');
    } finally {
      setSavingCell(false);
    }
  };

  const handleAddLine = async () => {
    const cleanName = newName.trim();
    const cleanCode = (newCode.trim() || cleanName).toUpperCase().replace(/[^A-Z0-9_\u4e00-\u9fa5]/g, '');
    if (!cleanName || !cleanCode) {
      pushToast('请输入产品线名称与编码', 'error');
      return;
    }
    try {
      await saveCustomTargetProductLine({ code: cleanCode, name: cleanName, unit: '万元', enabled: true });
      setNewCode('');
      setNewName('');
      setReloadSeq((n) => n + 1);
      pushToast(`已新增产品线列「${cleanName}」`, 'success');
    } catch {
      pushToast('新增产品线失败，请重试', 'error');
    }
  };

  const handleToggleLine = async (line: CustomTargetProductLine) => {
    try {
      await saveCustomTargetProductLine({ ...line, enabled: !line.enabled });
      setReloadSeq((n) => n + 1);
    } catch {
      pushToast('切换列显示失败', 'error');
    }
  };

  const handleRenameLine = async (line: CustomTargetProductLine) => {
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      pushToast('请输入产品线名称', 'warning');
      return;
    }
    try {
      await saveCustomTargetProductLine({ ...line, name: trimmed });
      setRenamingId(null);
      setRenameDraft('');
      setReloadSeq((n) => n + 1);
    } catch {
      pushToast('重命名失败', 'error');
    }
  };

  const handleMoveLine = async (idx: number, delta: -1 | 1) => {
    const list = [...(treeData?.lines || [])];
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const [moved] = list.splice(idx, 1);
    list.splice(targetIdx, 0, moved);
    try {
      await reorderCustomTargetProductLines(list.map((x) => x.id));
      setReloadSeq((n) => n + 1);
    } catch {
      pushToast('排序保存失败', 'error');
    }
  };

  const handleDeleteLine = async (line: CustomTargetProductLine) => {
    if ((treeData?.lines.length || 0) <= 1) {
      pushToast('至少保留 1 个产品线列', 'warning');
      return;
    }
    try {
      await deleteCustomTargetProductLine(line.id);
      setReloadSeq((n) => n + 1);
      pushToast(`已移除产品线「${line.name}」`, 'info');
    } catch {
      pushToast('移除产品线失败', 'error');
    }
  };

  useEffect(() => {
    if (!configModalOpen) {
      setNewName('');
      setNewCode('');
      setRenamingId(null);
      setRenameDraft('');
    }
  }, [configModalOpen]);

  const flattenedRows = useMemo(() => {
    const rows: { node: TargetTreeNode; depth: number }[] = [];
    const walk = (nodes: TargetTreeNode[], depth: number) => {
      nodes.forEach((n) => {
        rows.push({ node: n, depth });
        if (n.children && n.children.length > 0 && expandedIds[n.id]) {
          walk(n.children, depth + 1);
        }
      });
    };
    if (treeData?.roots) walk(treeData.roots, 0);
    return rows;
  }, [treeData, expandedIds]);

  return (
    <div className="space-y-3">
      <DataTableCard>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => expandAll(true)}
              className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
            >
              全部展开
            </button>
            <button
              type="button"
              onClick={() => expandAll(false)}
              className="oa-btn-ghost h-7 px-2.5 text-[11.5px]"
            >
              收起至部门
            </button>
          </div>
          <div className="inline-flex rounded-lg border border-[#DCE4F0] bg-[#F3F6FA] p-0.5 text-[11.5px]">
            <button
              type="button"
              aria-pressed={metricView === 'compare'}
              onClick={() => setMetricView('compare')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                metricView === 'compare'
                  ? 'bg-white font-semibold text-[#1D46B8] shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              目标 / 实际
            </button>
            <button
              type="button"
              aria-pressed={metricView === 'gap'}
              onClick={() => setMetricView('gap')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                metricView === 'gap'
                  ? 'bg-white font-semibold text-[#1D46B8] shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              差额缺口
            </button>
          </div>
        </div>

        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="产品线目标明细" aria-busy={loading}>
          <table className="oa-table w-full min-w-[1040px] text-xs">
            <thead>
              <tr>
                <th className="sm:sticky sm:left-0 sm:z-10 min-w-[216px] bg-[#FAFBFD] py-2.5 pl-4 pr-2">
                  组织架构 / 销售人员
                </th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right">年度总目标(万)</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right">实际完成(万)</th>
                <th className="whitespace-nowrap px-2.5 py-2.5 text-right">差额 / 达成率</th>
                {enabledLines.map((line) => (
                  <th key={line.id} className="whitespace-nowrap px-2.5 py-2.5 text-right">
                    {line.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && flattenedRows.length === 0 ? (
                <TableSkeletonRows cols={4 + Math.max(1, enabledLines.length)} rows={6} />
              ) : flattenedRows.length === 0 ? (
                <TableEmptyState colSpan={4 + Math.max(1, enabledLines.length)} title="当前筛选条件下暂无目标节点" />
              ) : (
                flattenedRows.map(({ node, depth }) => {
                  const hasChildren = Boolean(node.children && node.children.length > 0);
                  const isExpanded = Boolean(expandedIds[node.id]);
                  const isPerson = node.level === 'person';
                  const rowBg =
                    node.level === 'org'
                      ? 'bg-[#F4F7FC] font-semibold'
                      : node.level === 'dept'
                      ? 'bg-[#FAFBFD]'
                      : 'bg-white';
                  const stickyBg =
                    node.level === 'org'
                      ? 'bg-[#F4F7FC] group-hover/row:bg-[#EEF3FF]'
                      : node.level === 'dept'
                      ? 'bg-[#FAFBFD] group-hover/row:bg-[#F5F8FF]'
                      : 'bg-white group-hover/row:bg-[#F5F8FF]';

                  return (
                    <tr key={node.id} className={`oa-row group/row ${rowBg}`}>
                      <td className={`sm:sticky sm:left-0 sm:z-10 py-2.5 pl-3 pr-2 transition-colors shadow-[4px_0_8px_-4px_rgba(15,23,42,0.06)] ${stickyBg}`}>
                      <div
                        className="flex items-center gap-1.5"
                        style={{ paddingLeft: `${depth * 18}px` }}
                      >
                        {hasChildren ? (
                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            aria-label={`${isExpanded ? '收起' : '展开'}${node.name}`}
                            onClick={() => toggleExpand(node.id)}
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-[#E2E8F0]/60"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        ) : (
                          <span className="inline-block w-5 shrink-0" />
                        )}
                        {isPerson ? (
                          <AvatarChip name={node.name} showName size="sm" />
                        ) : (
                          <span className="font-semibold text-slate-900">{node.name}</span>
                        )}
                        <span className="rounded bg-[#EEF3FF] px-1.5 py-0.5 text-[10px] font-medium text-[#1D46B8]">
                          {node.roleLabel}
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums text-slate-900">
                      ¥{fmtWan(node.totalTarget)}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold tabular-nums text-[#2356D8]">
                      ¥{fmtWan(node.totalActual)}
                    </td>
                    <td className="whitespace-nowrap px-2.5 py-2.5 text-right">
                      <div className="inline-flex flex-col items-end gap-1">
                        <span
                          className={`font-semibold tabular-nums ${
                            node.totalGap >= 0
                              ? 'text-[#0F8A5F]'
                              : node.completionPct >= 80
                              ? 'text-[#D97706]'
                              : 'text-[#DC2626]'
                          }`}
                        >
                          {node.totalGap >= 0 ? '+' : ''}
                          {fmtWan(node.totalGap)}万 · {node.completionPct}%
                        </span>
                        <div className="w-20">
                          <ProgressBar
                            value={Math.min(100, node.completionPct)}
                            showLabel={false}
                            widthClass="w-full"
                            tone={
                              node.completionPct >= 100
                                ? 'emerald'
                                : node.completionPct >= 80
                                ? 'brand'
                                : 'rose'
                            }
                          />
                        </div>
                      </div>
                    </td>
                    {enabledLines.map((line) => {
                      const t = node.lineTargets[line.code] ?? 0;
                      const a = node.lineActuals[line.code] ?? 0;
                      const g = node.lineGaps[line.code] ?? 0;
                      const isEditing =
                        editingCell?.nodeId === node.id && editingCell?.code === line.code;

                      return (
                        <td
                          key={line.id}
                          className="whitespace-nowrap px-2.5 py-2 text-right tabular-nums"
                        >
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1">
                              <input
                                aria-label={`${node.name}的${line.name}目标（万）`}
                                disabled={savingCell}
                                autoFocus
                                type="number"
                                min={0}
                                step="1"
                                value={editingCell.value}
                                onChange={(e) =>
                                  setEditingCell({ ...editingCell, value: e.target.value })
                                }
                                onBlur={(e) => {
                                  if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) void commitInlineEdit();
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) void commitInlineEdit();
                                  if (e.key === 'Escape') setEditingCell(null);
                                }}
                                className="oa-input h-8 w-24 px-1.5 text-right text-xs font-semibold tabular-nums"
                              />
                              <button
                                type="button"
                                aria-label="保存目标"
                                disabled={savingCell}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => void commitInlineEdit()}
                                className="inline-flex h-8 w-8 items-center justify-center rounded bg-[#2356D8] text-white"
                              >
                                <Check className="h-3 w-3" />
                              </button>
                            </div>
                          ) : metricView === 'compare' ? (
                            <button
                              type="button"
                              disabled={!isPerson || !canManage || savingCell}
                              aria-label={isPerson ? `${node.name}的${line.name}目标 ${fmtWan(t)} 万，实际 ${fmtWan(a)} 万` : undefined}
                              onClick={() => {
                                if (!isPerson || !canManage) return;
                                setEditingCell({
                                  nodeId: node.id,
                                  code: line.code,
                                  value: String(t),
                                });
                              }}
                              className={`inline-flex flex-col items-end rounded disabled:cursor-default focus-visible:ring-2 focus-visible:ring-brand-500 px-1.5 py-0.5 ${
                                isPerson && canManage
                                  ? 'cursor-pointer hover:bg-[#EEF3FF] hover:ring-1 hover:ring-[#C7D8FE]'
                                  : ''
                              }`}
                              title={isPerson && canManage ? '编辑目标金额' : undefined}
                            >
                              <span className="font-semibold text-slate-900">{fmtWan(t)}</span>
                              <span
                                className={`text-[10.5px] ${
                                  a >= t ? 'text-[#0F8A5F]' : 'text-slate-500'
                                }`}
                              >
                                实 {fmtWan(a)}
                              </span>
                            </button>
                          ) : (
                            <span
                              className={`font-semibold ${
                                g >= 0
                                  ? 'text-[#0F8A5F]'
                                  : Math.abs(g) <= t * 0.15
                                  ? 'text-[#D97706]'
                                  : 'text-[#DC2626]'
                              }`}
                            >
                              {g >= 0 ? '+' : ''}
                              {fmtWan(g)}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
              )}
            </tbody>
          </table>
        </div>
      </DataTableCard>

      {/* 自定义产品线列配置弹窗 */}
      <Modal
        open={configModalOpen}
        onClose={onCloseConfigModal}
        title="自定义产品线指标列"
        icon={<SlidersHorizontal className="h-4 w-4" />}
        maxWidthClass="max-w-xl"
        footer={
          <button type="button" onClick={onCloseConfigModal} className="oa-btn-brand h-8 px-4 text-xs">
            完成
          </button>
        }
      >
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-12 gap-2">
            <input
              aria-label="新增产品线名称"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="产品线名称"
              className="oa-input col-span-12 h-9 text-xs sm:col-span-6 sm:h-8"
            />
            <input
              aria-label="产品线编码"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="编码（如 XDR）"
              className="oa-input col-span-7 h-9 font-mono text-xs uppercase sm:col-span-3 sm:h-8"
            />
            <button
              type="button"
              onClick={() => void handleAddLine()}
              className="oa-btn-brand col-span-5 h-9 justify-center text-xs sm:col-span-3 sm:h-8"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增列</span>
            </button>
          </div>

          <div className="divide-y divide-[#EDF2F7] rounded-xl border border-[#DCE4F0] bg-white">
            {(treeData?.lines || []).map((line, idx) => (
              <div key={line.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:flex-nowrap">
                <div className="flex min-w-0 items-center gap-2">
                  <span title={line.code} className="max-w-24 truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
                    {line.code}
                  </span>
                  {renamingId === line.id ? (
                    <div className="flex items-center gap-1">
                      <input
                        aria-label="产品线名称"
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) void handleRenameLine(line);
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setRenamingId(null);
                          }
                        }}
                        className="oa-input h-6 w-28 px-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleRenameLine(line)}
                        className="rounded bg-[#2356D8] px-2 py-0.5 text-[11px] font-semibold text-white"
                      >
                        保存
                      </button>
                    </div>
                  ) : (
                    <span
                      className={`truncate font-semibold ${
                        line.enabled ? 'text-slate-900' : 'text-slate-400 line-through'
                      }`}
                    >
                      {line.name}
                    </span>
                  )}
                </div>

                <div className="ml-auto flex shrink-0 items-center gap-1 [&>button]:min-h-8 [&>button]:min-w-8" role="group" aria-label={line.name}>
                  <button
                    type="button"
                    aria-label="上移"
                    disabled={idx === 0}
                    onClick={() => void handleMoveLine(idx, -1)}
                    className="rounded p-1 text-slate-400 hover:bg-[#F1F5F9] hover:text-slate-700 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="下移"
                    disabled={idx === (treeData?.lines.length || 1) - 1}
                    onClick={() => void handleMoveLine(idx, 1)}
                    className="rounded p-1 text-slate-400 hover:bg-[#F1F5F9] hover:text-slate-700 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="重命名"
                    onClick={() => {
                      setRenamingId(line.id);
                      setRenameDraft(line.name);
                    }}
                    className="rounded p-1 text-slate-400 hover:bg-[#EEF3FF] hover:text-[#2356D8]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={line.enabled ? '隐藏列' : '显示列'}
                    onClick={() => void handleToggleLine(line)}
                    className="rounded p-1 text-slate-400 hover:bg-[#F1F5F9] hover:text-slate-700"
                  >
                    {line.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  </button>
                  <Popconfirm
                    title={`确认移除产品线「${line.name}」？`}
                    okText="移除"
                    cancelText="取消"
                    okButtonProps={{ danger: true }}
                    disabled={(treeData?.lines.length || 0) <= 1}
                    onConfirm={() => void handleDeleteLine(line)}
                  >
                    <button
                      type="button"
                      aria-label="删除"
                      disabled={(treeData?.lines.length || 0) <= 1}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-[#DC2626] disabled:cursor-not-allowed disabled:opacity-30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </Popconfirm>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
};
