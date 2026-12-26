import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock,
  MessageSquareText,
  UserCheck,
} from 'lucide-react';
import { AvatarChip } from '@/components/ui/StripeKit';
import { StatusBadge } from '@/components/common/StatusBadge';
import type { ApprovalLogEntry, WorkflowNode } from '@/types/oa';

interface WorkflowFlowchartProps {
  nodes: WorkflowNode[];
  logs?: ApprovalLogEntry[];
}

const NODE_THEME = {
  done: {
    bar: 'bg-[#0F8A5F]',
    border: 'border-emerald-200/90 hover:border-emerald-300',
    ring: 'ring-[#0F8A5F]/20',
    badge: 'bg-emerald-50 text-[#0F8A5F] ring-emerald-200/80',
    iconBg: 'bg-[#0F8A5F] text-white',
    label: '已办',
  },
  active: {
    bar: 'bg-[#2356D8]',
    border: 'border-[#93B4FD] hover:border-[#2356D8]',
    ring: 'ring-[#2356D8]/20',
    badge: 'bg-[#EEF3FF] text-[#1D46B8] ring-[#C7D8FE]',
    iconBg: 'bg-[#2356D8] text-white',
    label: '进行中',
  },
  error: {
    bar: 'bg-[#DC2626]',
    border: 'border-rose-200 hover:border-rose-300',
    ring: 'ring-rose-500/20',
    badge: 'bg-rose-50 text-[#DC2626] ring-rose-200/80',
    iconBg: 'bg-[#DC2626] text-white',
    label: '异常',
  },
  pending: {
    bar: 'bg-slate-300',
    border: 'border-[#E2E8F0] hover:border-[#CBD5E1]',
    ring: 'ring-slate-300/30',
    badge: 'bg-slate-100 text-slate-500 ring-slate-200/80',
    iconBg: 'bg-white text-slate-400 ring-1 ring-[#CBD5E1]',
    label: '未开始',
  },
} as const;

export const WorkflowFlowchart: React.FC<WorkflowFlowchartProps> = ({ nodes, logs = [] }) => {
  const defaultId = useMemo(() => {
    const active = nodes.find((n) => n.status === 'active' || n.status === 'error');
    if (active) return active.id;
    const lastDone = [...nodes].reverse().find((n) => n.status === 'done');
    return lastDone?.id ?? nodes[0]?.id ?? null;
  }, [nodes]);

  const [selectedId, setSelectedId] = useState<string | null>(defaultId);

  const doneCount = useMemo(() => nodes.filter((n) => n.status === 'done').length, [nodes]);
  const progressPct = nodes.length > 0 ? Math.round((doneCount / nodes.length) * 100) : 0;

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedId) ?? nodes[0] ?? null,
    [nodes, selectedId]
  );

  const matchingLogs = useMemo(() => {
    if (!selectedNode) return [];
    return logs.filter(
      (l) =>
        l.nodeName === selectedNode.label ||
        (selectedNode.assignee && l.operator === selectedNode.assignee)
    );
  }, [logs, selectedNode]);

  return (
    <div className="space-y-4">
      {/* 顶栏：进度摘要与状态图例 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="text-[13px] font-semibold text-slate-900">审批流转画布</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FF] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#1D46B8] ring-1 ring-inset ring-[#C7D8FE]">
            已完成 {doneCount} / {nodes.length} · {progressPct}%
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3.5 text-[11.5px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#0F8A5F]" />
            已办
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#2356D8] opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#2356D8]" />
            </span>
            进行中
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
            异常
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-300" />
            未开始
          </span>
        </div>
      </div>

      {/* 点阵画布与流转节点卡片 */}
      <div
        className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-5 py-6"
        style={{
          backgroundImage: 'radial-gradient(rgba(148,163,184,0.28) 1px, transparent 1px)',
          backgroundSize: '18px 18px',
        }}
      >
        <div className="flex min-w-max items-center">
          {nodes.map((node, idx) => {
            const isLast = idx === nodes.length - 1;
            const nextNode = !isLast ? nodes[idx + 1] : null;
            const theme = NODE_THEME[node.status];
            const isSelected = selectedNode?.id === node.id;
            const nodeLogs = logs.filter((l) => l.nodeName === node.label);

            const connectorDone = node.status === 'done';
            const connectorActive = node.status === 'done' && nextNode?.status === 'active';

            return (
              <React.Fragment key={node.id}>
                <motion.button
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={() => setSelectedId(node.id)}
                  className={`relative w-[164px] shrink-0 overflow-hidden rounded-xl border bg-white p-3 text-left shadow-[0_2px_8px_rgba(15,23,42,0.05)] transition-all ${
                    theme.border
                  } ${
                    isSelected
                      ? `ring-2 ${
                          node.status === 'active'
                            ? 'ring-[#2356D8]/35 border-[#2356D8]'
                            : node.status === 'done'
                            ? 'ring-[#0F8A5F]/30 border-[#0F8A5F]'
                            : node.status === 'error'
                            ? 'ring-[#DC2626]/30 border-[#DC2626]'
                            : 'ring-[#2356D8]/25 border-[#93B4FD]'
                        } shadow-[0_6px_18px_rgba(35,86,216,0.1)]`
                      : ''
                  } ${node.status === 'pending' ? 'opacity-80' : ''}`}
                >
                  {/* 顶部语义色条 */}
                  <span className={`absolute inset-x-0 top-0 h-[3px] ${theme.bar}`} />

                  {/* 节点序号 / 状态图标 + 状态胶囊 */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10.5px] font-bold ${theme.iconBg}`}
                    >
                      {node.status === 'done' ? (
                        <Check className="h-3 w-3" />
                      ) : node.status === 'active' ? (
                        <Clock className="h-3 w-3" />
                      ) : node.status === 'error' ? (
                        <AlertTriangle className="h-3 w-3" />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${theme.badge}`}
                    >
                      {node.status === 'active' && (
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2356D8]" />
                      )}
                      {theme.label}
                    </span>
                  </div>

                  {/* 节点标题与角色 */}
                  <div className="mt-2.5">
                    <div
                      className={`truncate text-xs font-semibold ${
                        node.status === 'pending' ? 'text-slate-500' : 'text-slate-900'
                      }`}
                    >
                      {node.label}
                    </div>
                    <div className="mt-0.5 truncate text-[10.5px] text-slate-400">{node.role}</div>
                  </div>

                  {/* 处理人与时间 */}
                  <div className="mt-2.5 flex items-center justify-between gap-1.5 border-t border-[#F1F5F9] pt-2">
                    {node.assignee ? (
                      <div className="flex min-w-0 items-center gap-1.5">
                        <AvatarChip name={node.assignee} size="sm" />
                        <span className="truncate text-[11px] font-medium text-slate-700">
                          {node.assignee}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">待分配</span>
                    )}
                    {nodeLogs.length > 0 && (
                      <span
                        title={`${nodeLogs.length} 条审批意见`}
                        className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-[#2356D8]"
                      >
                        <MessageSquareText className="h-3 w-3" />
                        {nodeLogs.length}
                      </span>
                    )}
                  </div>

                  {node.completedAt && (
                    <div className="mt-1.5 truncate font-mono text-[10px] tabular-nums text-slate-400">
                      {node.completedAt}
                    </div>
                  )}
                </motion.button>

                {/* 流转箭头连接桥 */}
                {!isLast && (
                  <div className="flex w-10 shrink-0 items-center justify-center px-1">
                    <div className="relative flex w-full items-center">
                      <div
                        className={`h-[2px] flex-1 rounded-full ${
                          connectorActive
                            ? 'bg-gradient-to-r from-[#0F8A5F] to-[#2356D8]'
                            : connectorDone
                            ? 'bg-[#0F8A5F]/65'
                            : 'border-t border-dashed border-[#CBD5E1] bg-transparent'
                        }`}
                      />
                      <ChevronRight
                        className={`-ml-1.5 h-3.5 w-3.5 shrink-0 ${
                          connectorActive
                            ? 'text-[#2356D8]'
                            : connectorDone
                            ? 'text-[#0F8A5F]/80'
                            : 'text-slate-300'
                        }`}
                      />
                    </div>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>

      {/* 节点审批意见速览卡（随节点点击实时联动） */}
      <AnimatePresence mode="wait">
        {selectedNode && (
          <motion.div
            key={selectedNode.id}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF2F7] pb-2.5">
              <div className="flex items-center gap-2">
                <UserCheck className="h-3.5 w-3.5 text-[#2356D8]" />
                <span className="text-xs font-semibold text-slate-900">{selectedNode.label}</span>
                <span className="text-[11px] text-slate-400">· {selectedNode.role}</span>
              </div>
              <div className="flex items-center gap-2 text-[11px]">
                {selectedNode.assignee && (
                  <span className="text-slate-600">处理人：{selectedNode.assignee}</span>
                )}
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset ${
                    NODE_THEME[selectedNode.status].badge
                  }`}
                >
                  {NODE_THEME[selectedNode.status].label}
                </span>
              </div>
            </div>

            {matchingLogs.length > 0 ? (
              <div className="mt-3 space-y-2.5">
                {matchingLogs.map((log) => (
                  <div
                    key={log.id}
                    className="flex flex-col gap-1 rounded-lg bg-[#F8FAFC] px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AvatarChip name={log.operator} showName size="sm" />
                        <StatusBadge value={log.action} />
                      </div>
                      <span className="font-mono text-[10.5px] tabular-nums text-slate-400">
                        {log.timestamp}
                      </span>
                    </div>
                    <p className="pl-8 leading-relaxed text-slate-600">{log.comment}</p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="mt-3 text-xs text-slate-400">
                {selectedNode.status === 'active'
                  ? '该节点正在审批处理中，暂无提交意见'
                  : selectedNode.status === 'pending'
                  ? '尚未流转至当前节点'
                  : selectedNode.completedAt
                  ? `已于 ${selectedNode.completedAt} 完成处理`
                  : '暂无节点审批意见'}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
